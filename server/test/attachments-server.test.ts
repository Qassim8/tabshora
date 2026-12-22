/**
 * What only the server can show for attachments (B2-3c): the type read from
 * the bytes, the files on disk and nothing in the database, the signed link
 * (expiry and tampering), hidden files out of scope, and no way out of the
 * files directory.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { ATTACHMENT_MAX_BYTES, type Id } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { createFileStore, FileKeyError } from "../src/files/store";
import { FILE_URL_TTL_SECONDS } from "../src/files/signedUrl";
import type { Fixture } from "./support/appFixture";

const make = parityTargets[0]![1];
type Raw = { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
type ServerParity = Parity & { rawPool: Raw; fixture: Fixture };

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const url = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;

describe("attachments on the server", () => {
  let h: ServerParity;
  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.as("owner");
  });
  afterEach(() => h.close());

  const upload = (bytes: Buffer, mimeType: "image/jpeg" | "image/png" = "image/jpeg") =>
    h.services.attachments.upload({ fileName: "p", mimeType, dataUrl: url(mimeType, bytes) });
  const codeOf = async (p: Promise<unknown>) => ((await p.catch((e: unknown) => e)) as AppError).code;
  const keyOf = async (id: Id) =>
    String((await h.rawPool.query("select storage_key from attachments where id = $1", [id])).rows[0]?.storage_key);
  /** A browser fetching the link: no cookie, no headers. */
  const fetchLink = (link: string) => h.fixture.app.inject({ method: "GET", url: link });

  it("reads the type from the bytes, not from what the client says", async () => {
    expect(await codeOf(upload(PNG, "image/jpeg"))).toBe("validation");
    expect(await codeOf(upload(JPEG, "image/png"))).toBe("validation");
    expect(await codeOf(upload(Buffer.from("<svg onload=alert(1)>"), "image/png"))).toBe("validation");
    await expect(upload(PNG, "image/png")).resolves.toHaveProperty("id");
  });

  it("takes a file of exactly the limit and refuses one byte more", async () => {
    const of = (size: number) => Buffer.concat([JPEG, Buffer.alloc(size - JPEG.length)]);
    await expect(upload(of(ATTACHMENT_MAX_BYTES))).resolves.toHaveProperty("id");
    expect(await codeOf(upload(of(ATTACHMENT_MAX_BYTES + 1)))).toBe("validation");
    // Past the body limit of the route: refused before anything is decoded.
    await expect(upload(of(1_600_000))).rejects.toBeInstanceOf(AppError);
    expect((await h.rawPool.query("select count(*)::int as n from attachments where size_bytes > $1", [ATTACHMENT_MAX_BYTES])).rows[0]?.n).toBe(0);
  });

  it("keeps the bytes in FILES_DIR and only the description in the database", async () => {
    const { id } = await upload(PNG, "image/png");
    const key = await keyOf(id);
    expect(key).toBe(`${id.slice(0, 2)}/${id}.png`);
    expect(readFileSync(path.join(h.fixture.filesDir, key))).toEqual(PNG);
    const columns = await h.rawPool.query("select column_name from information_schema.columns where table_name = 'attachments'");
    expect(columns.rows.map((r) => r.column_name).sort()).toEqual(
      ["created_at", "created_by", "file_name", "id", "mime_type", "sha256", "size_bytes", "storage_key", "updated_at"],
    );
  });

  it("serves the file through the signed link, as that type and nothing else", async () => {
    const { id } = await upload(PNG, "image/png");
    const { url: link } = await h.services.attachments.get(id);
    expect(link).toMatch(new RegExp(`^/api/v1/files/${id}\\?exp=\\d+&sig=[\\w-]{43}$`));
    const res = await fetchLink(link);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload).toEqual(PNG);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("sandbox");
    expect(res.headers["cache-control"]).toBe(`private, max-age=${FILE_URL_TTL_SECONDS}`);
  });

  it("the link stops working when its time is up", async () => {
    const { id } = await upload(JPEG);
    const { url: link } = await h.services.attachments.get(id);
    const issued = h.fixture.clock.now.getTime();
    h.fixture.clock.now = new Date(issued + (FILE_URL_TTL_SECONDS - 1) * 1000);
    expect((await fetchLink(link)).statusCode).toBe(200);
    h.fixture.clock.now = new Date(issued + FILE_URL_TTL_SECONDS * 1000);
    expect((await fetchLink(link)).statusCode).toBe(403);
  });

  it("a changed expiry, signature or id is refused", async () => {
    const a = (await upload(JPEG)).id;
    const b = (await upload(PNG, "image/png")).id;
    const link = new URL((await h.services.attachments.get(a)).url, "http://x");
    const exp = Number(link.searchParams.get("exp"));
    const sig = link.searchParams.get("sig")!;
    const tries = [
      `/api/v1/files/${a}?exp=${exp + 3600}&sig=${sig}`,
      `/api/v1/files/${a}?exp=${exp}&sig=${sig.slice(0, -2)}${sig.endsWith("AA") ? "BB" : "AA"}`,
      `/api/v1/files/${a}?exp=${exp}&sig=${sig.slice(0, 20)}`,
      `/api/v1/files/${b}?exp=${exp}&sig=${sig}`,
    ];
    for (const t of tries) expect((await fetchLink(t)).statusCode, t).toBe(403);
    // No signature at all, and no session can stand in for it.
    expect((await fetchLink(`/api/v1/files/${a}`)).statusCode).toBe(422);
    expect((await fetchLink(`/api/v1/files/${a}?exp=${exp}&sig=${sig}`)).statusCode).toBe(200);
  });

  it("gives no link to a photo outside the caller's scope", async () => {
    const { id } = await upload(JPEG);
    const jeddah = h.seed.db.enrollments.find(
      (e) => e.status === "active" && e.branchId === h.seed.scenarios.branches.jeddah,
    )!;
    await h.services.students.update(jeddah.studentId, { photoAttachmentId: id });
    await h.as("branchManager");
    const res = await h.services.attachments.get(id).then(
      (c) => c.url,
      (e: unknown) => (e as AppError).code,
    );
    expect(res).toBe("not_found");
  });

  it("never reads outside the files directory, whatever the row says", async () => {
    const store = createFileStore(h.fixture.filesDir);
    for (const key of ["../x", "..", ".", "", "a/../../x", path.resolve(h.fixture.filesDir, "..", "x")])
      expect(() => store.resolve(key), key).toThrow(FileKeyError);
    expect(store.resolve("ab/c.jpg")).toBe(path.join(path.resolve(h.fixture.filesDir), "ab", "c.jpg"));

    const outside = path.join(h.fixture.filesDir, "..", `tb-outside-${crypto.randomUUID()}.txt`);
    writeFileSync(outside, "لا يُقرأ");
    try {
      const { id } = await upload(JPEG);
      const { url: link } = await h.services.attachments.get(id);
      await h.rawPool.query("update attachments set storage_key = $2 where id = $1", [id, `../${path.basename(outside)}`]);
      const res = await fetchLink(link);
      expect(res.statusCode).toBe(500);
      expect(res.body).not.toContain("لا يُقرأ");
    } finally {
      rmSync(outside, { force: true });
    }
  });

  it("the application role can neither rewrite nor remove an attachment row", async () => {
    const granted = await h.rawPool.query(
      `select has_table_privilege('tabshora_app', 'attachments', 'UPDATE') as u,
              has_table_privilege('tabshora_app', 'attachments', 'DELETE') as d,
              has_table_privilege('tabshora_app', 'attachments', 'INSERT') as i`,
    );
    expect(granted.rows[0]).toEqual({ u: false, d: false, i: true });
  });
});
