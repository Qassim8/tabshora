import { describe, expect, it } from "vitest";
import {
  defaultEnabledModules,
  moduleSetProblem,
  offersCurrencyChoice,
  visibleCurrency,
} from "./modules";

describe("modules", () => {
  it("the first release is core, fees, cash, the canteen and attendance (DEC-051)", () => {
    expect(defaultEnabledModules()).toEqual(["core", "fees", "cash", "canteen", "attendance"]);
  });

  it("refuses platforms without identity", () => {
    expect(moduleSetProblem(["core", "platforms"])).toMatch(/بيانات الهوية/);
    expect(moduleSetProblem(["core", "identity", "platforms"])).toBeNull();
  });

  it("the core cannot be switched off", () => {
    expect(moduleSetProblem(["fees"])).not.toBeNull();
  });

  it("without multi_currency only the branch currency is visible", () => {
    expect(offersCurrencyChoice(["core"])).toBe(false);
    expect(visibleCurrency(false, "SAR", "SAR")).toBe(true);
    expect(visibleCurrency(false, "SAR", "USD")).toBe(false);
    expect(visibleCurrency(true, "SAR", "USD")).toBe(true);
  });
});
