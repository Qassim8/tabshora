import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/errors";
import { createRequester } from "./request";

type Reply = { status: number; body?: unknown };
const respond = (r: Reply) =>
  new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), {
    status: r.status,
    headers: { "content-type": "application/json" },
  });

function setup(replies: Reply[], cookie: string | null = "csrf-value") {
  const queue = [...replies];
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = queue.shift();
    if (!r) return Promise.reject(new TypeError("offline"));
    return Promise.resolve(respond(r));
  }) as unknown as typeof fetch;
  const request = createRequester({ baseUrl: "/api", fetchFn, readCookie: () => cookie });
  return { request, calls };
}

const unauth = { status: 401, body: { error: { code: "unauthenticated", message: "x", details: null, requestId: "1" } } };

describe("the HTTP requester", () => {
  it("sends cookies, JSON and the CSRF header on changes only", async () => {
    const { request, calls } = setup([{ status: 200, body: { a: 1 } }, { status: 204 }]);
    await request("/v1/me", { query: { page: 2, q: null } });
    await request("/v1/auth/logout", { method: "POST", body: { x: 1 } });
    expect(calls[0]?.url).toBe("/api/v1/me?page=2");
    expect(calls[0]?.init.credentials).toBe("same-origin");
    expect((calls[0]?.init.headers as Record<string, string>)["x-csrf-token"]).toBeUndefined();
    const post = calls[1]?.init.headers as Record<string, string>;
    expect(post["x-csrf-token"]).toBe("csrf-value");
    expect(post["content-type"]).toBe("application/json");
    expect(calls[1]?.init.body).toBe('{"x":1}');
  });

  it("returns the JSON body, or undefined for 204", async () => {
    const { request } = setup([{ status: 200, body: { a: 1 } }, { status: 204 }]);
    expect(await request("/v1/x")).toEqual({ a: 1 });
    expect(await request("/v1/y", { method: "POST" })).toBeUndefined();
  });

  it("refreshes once when the session cookie ended, then repeats the request", async () => {
    const { request, calls } = setup([unauth, { status: 204 }, { status: 200, body: { ok: true } }]);
    expect(await request("/v1/me")).toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(["/api/v1/me", "/api/v1/auth/refresh", "/api/v1/me"]);
    expect(calls[1]?.init.method).toBe("POST");
  });

  it("parallel requests share one refresh", async () => {
    const { request, calls } = setup([unauth, unauth, { status: 204 }, { status: 200, body: 1 }, { status: 200, body: 2 }]);
    const [a, b] = await Promise.all([request("/v1/a"), request("/v1/b")]);
    expect([a, b].sort()).toEqual([1, 2]);
    expect(calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(1);
  });

  it("gives up with unauthenticated when the refresh fails, and does not loop", async () => {
    const { request, calls } = setup([unauth, unauth]);
    await expect(request("/v1/me")).rejects.toMatchObject({ code: "unauthenticated" });
    expect(calls).toHaveLength(2);
  });

  it("does not refresh for the sign-in call: the uniform message reaches the user", async () => {
    const bad = { status: 401, body: { error: { code: "unauthenticated", message: "البريد أو كلمة المرور غير صحيحة", details: null, requestId: "1" } } };
    const { request, calls } = setup([bad]);
    await expect(request("/v1/auth/login", { method: "POST", body: {}, noRefresh: true })).rejects.toThrow("البريد أو كلمة المرور غير صحيحة");
    expect(calls).toHaveLength(1);
  });

  it("does not refresh on password_change_required (403) or other errors", async () => {
    const { request, calls } = setup([{ status: 403, body: { error: { code: "password_change_required", message: "غيّر", details: null, requestId: "1" } } }]);
    await expect(request("/v1/x")).rejects.toMatchObject({ code: "password_change_required" });
    expect(calls).toHaveLength(1);
  });

  it("turns the API's error body into the same AppError the mock throws", async () => {
    const { request } = setup([
      { status: 409, body: { error: { code: "conflict", message: "مكرر", details: { a: 1 }, requestId: "1" } } },
      { status: 429, body: { error: { code: "rate_limited", message: "كثير", details: { retryAfterS: 30 }, requestId: "1" } } },
    ]);
    const c = await request("/v1/x").catch((e: unknown) => e);
    expect(c).toBeInstanceOf(AppError);
    expect(c).toMatchObject({ code: "conflict", message: "مكرر", details: { a: 1 } });
    expect(await request("/v1/y").catch((e: unknown) => e)).toMatchObject({ code: "rate_limited" });
  });

  it("maps a lost connection and a server error to network", async () => {
    const { request } = setup([{ status: 500, body: "boom" }]);
    expect(await request("/v1/x").catch((e: unknown) => e)).toMatchObject({ code: "network" });
    expect(await request("/v1/x").catch((e: unknown) => e)).toMatchObject({ code: "network" });
  });
});
