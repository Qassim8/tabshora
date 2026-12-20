import { describe, expect, it } from "vitest";
import {
  TEMP_ALPHABET,
  generateTemporaryPassword,
  passwordProblem,
} from "./password";

describe("generateTemporaryPassword", () => {
  it("makes xxxx-xxxx-xxxx without look-alike characters", () => {
    let i = 0;
    const p = generateTemporaryPassword(() => i++ % TEMP_ALPHABET.length);
    expect(p).toMatch(/^[^-]{4}-[^-]{4}-[^-]{4}$/);
    expect(p).not.toMatch(/[0OIl1]/);
  });

  it("uses every position of the alphabet and nothing outside it", () => {
    for (let n = 0; n < TEMP_ALPHABET.length; n++) {
      const p = generateTemporaryPassword(() => n);
      expect(p.replaceAll("-", "").split("").every((c) => c === TEMP_ALPHABET[n])).toBe(true);
    }
  });

  it("refuses a random source that goes out of range", () => {
    expect(() => generateTemporaryPassword(() => 999)).toThrow(RangeError);
  });
});

describe("passwordProblem", () => {
  it("wants at least ten characters", () => {
    expect(passwordProblem("short")).toMatch(/10/);
    expect(passwordProblem("a-long-enough-one")).toBeNull();
  });
  it("refuses the email, its local part, the name and one repeated character", () => {
    const ctx = { email: "Ali.Hassan@School.test", fullName: "علي حسن الأمين" };
    expect(passwordProblem("ali.hassan@school.test", ctx)).not.toBeNull();
    expect(passwordProblem("علي حسن الأمين", ctx)).not.toBeNull();
    expect(passwordProblem("aaaaaaaaaaaa")).not.toBeNull();
  });
  it("refuses an absurdly long password", () => {
    expect(passwordProblem("x".repeat(129) + "y")).not.toBeNull();
  });
});
