import { describe, expect, it } from "vitest";
import {
  encodeWithinLimit,
  PHOTO_MAX_BYTES,
  PhotoTooLargeError,
  photoSourceProblem,
} from "./photo";

/** A fake encoder: size grows with quality and with the pixel count. */
const fake = (basePx: number) => async (scale: number, quality: number) => ({
  size: Math.round(basePx * scale * scale * quality),
  scale,
  quality,
});

describe("photo compression", () => {
  it("returns the best quality that already fits", async () => {
    const out = await encodeWithinLimit(fake(250_000));
    expect(out.scale).toBe(1);
    expect(out.quality).toBe(0.9);
  });

  it("lowers the quality before shrinking the picture", async () => {
    const out = await encodeWithinLimit(fake(400_000));
    expect(out.scale).toBe(1);
    expect(out.quality).toBeLessThan(0.9);
    expect(out.size).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
  });

  it("shrinks the picture when quality alone is not enough", async () => {
    const out = await encodeWithinLimit(fake(900_000));
    expect(out.scale).toBeLessThan(1);
    expect(out.size).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
  });

  it("never returns more than the limit, and fails when it cannot", async () => {
    for (const px of [100_000, 350_000, 700_000, 1_200_000, 1_800_000]) {
      const out = await encodeWithinLimit(fake(px));
      expect(out.size).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
    }
    await expect(encodeWithinLimit(fake(50_000_000))).rejects.toBeInstanceOf(
      PhotoTooLargeError,
    );
  });

  it("accepts only JPG and PNG of a sane size", () => {
    expect(photoSourceProblem({ type: "image/jpeg", size: 2_000_000 })).toBeNull();
    expect(photoSourceProblem({ type: "image/png", size: 100 })).toBeNull();
    expect(photoSourceProblem({ type: "image/gif", size: 100 })).not.toBeNull();
    expect(photoSourceProblem({ type: "application/pdf", size: 100 })).not.toBeNull();
    expect(
      photoSourceProblem({ type: "image/jpeg", size: 20_000_000 }),
    ).not.toBeNull();
  });
});
