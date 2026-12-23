import { afterEach, describe, expect, it, vi } from "vitest";
import { pageCuts, sharePdfFile, shareOnWhatsApp } from "./documentOutput";

describe("pageCuts", () => {
  it("a document that fits is one page", () => {
    expect(pageCuts(1000, 1123, [200, 900])).toEqual([1000]);
  });

  it("cuts after the last whole row that fits the page, never through one", () => {
    // Page 1000 px; rows end at 300, 600, 960, 1100, 1500.
    expect(pageCuts(1900, 1000, [300, 600, 960, 1100, 1500])).toEqual([
      960, 1900,
    ]);
  });

  it("falls back to the page end when no row end is near it", () => {
    expect(pageCuts(2500, 1000, [100, 200])).toEqual([1000, 2000, 2500]);
  });

  it("never makes a sliver: a row end in the first 40% is not a cut", () => {
    expect(pageCuts(1600, 1000, [350])).toEqual([1000, 1600]);
  });

  it("keeps cutting while the rest is taller than a page", () => {
    const cuts = pageCuts(3200, 1000, [900, 1800, 2700]);
    expect(cuts).toEqual([900, 1800, 2700, 3200]);
  });
});

describe("shareOnWhatsApp", () => {
  const file = new File(["x"], "r.pdf", { type: "application/pdf" });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "canShare");
    Reflect.deleteProperty(navigator, "share");
    vi.restoreAllMocks();
  });

  it("shares the file and the text when the browser can share files", () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const res = shareOnWhatsApp({ file, text: "نص", phone: "+249912345678" });
    expect(res.outcome).toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [file], text: "نص" });
    expect(open).not.toHaveBeenCalled();
  });

  it("downloads the file and opens the chat with the text otherwise", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    URL.createObjectURL = vi.fn(() => "blob:x");
    const res = shareOnWhatsApp({ file, text: "نص", phone: "+249912345678" });
    expect(res.outcome).toBe("downloaded");
    expect(open).toHaveBeenCalledOnce();
    expect(String(open.mock.calls[0]?.[0])).toContain("wa.me");
  });
});

describe("sharePdfFile", () => {
  const file = new File(["x"], "r.pdf", { type: "application/pdf" });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "canShare");
    Reflect.deleteProperty(navigator, "share");
    vi.restoreAllMocks();
  });

  it("shares the file and the text where the browser shares files", () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(sharePdfFile({ file, text: "نص" }).outcome).toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [file], text: "نص" });
    expect(open).not.toHaveBeenCalled();
  });

  it("shares the file alone when there is nothing to say with it", () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    sharePdfFile({ file, text: "" });
    expect(share).toHaveBeenCalledWith({ files: [file] });
  });

  it("downloads the file otherwise, and opens no chat", () => {
    Object.assign(navigator, { canShare: () => false, share: vi.fn() });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    URL.createObjectURL = vi.fn(() => "blob:x");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    expect(sharePdfFile({ file, text: "نص" }).outcome).toBe("downloaded");
    expect(click).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });
});
