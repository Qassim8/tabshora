import { describe, expect, it } from "vitest";
import {
  DISABLED_ACCOUNT_MESSAGE,
  UNKNOWN_EMAIL_MESSAGE,
  matchLogin,
  normalizeEmail,
} from "./login";

const accounts = [
  { id: "u1", email: "Owner@Tabshora.example", isActive: true },
  { id: "u2", email: "manager@tabshora.example", isActive: true },
  { id: "u3", email: "old@tabshora.example", isActive: false },
];

describe("matching a login to an account", () => {
  it("finds the account whatever the case or the spaces", () => {
    expect(matchLogin(accounts, "owner@tabshora.example")).toEqual({ ok: true, id: "u1" });
    expect(matchLogin(accounts, "  MANAGER@tabshora.example ")).toEqual({ ok: true, id: "u2" });
  });

  it("an unknown email says so and what to do", () => {
    expect(matchLogin(accounts, "nobody@tabshora.example")).toEqual({
      ok: false,
      message: UNKNOWN_EMAIL_MESSAGE,
    });
    expect(matchLogin(accounts, "")).toEqual({ ok: false, message: UNKNOWN_EMAIL_MESSAGE });
  });

  it("a disabled account is refused with its own message", () => {
    expect(matchLogin(accounts, "old@tabshora.example")).toEqual({
      ok: false,
      message: DISABLED_ACCOUNT_MESSAGE,
    });
  });

  it("normalizes an email the same way everywhere", () => {
    expect(normalizeEmail("  A@B.C ")).toBe("a@b.c");
  });
});
