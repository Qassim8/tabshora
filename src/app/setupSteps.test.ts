import { describe, expect, it } from "vitest";
import type { Grant, SetupFacts } from "@/shared/schemas";
import {
  canHelpSetup,
  setupProgress,
  setupSteps,
  stepsInWords,
  type SetupStep,
} from "./setupSteps";

const none: SetupFacts = {
  schoolProfileDone: false,
  activeBranches: 0,
  currentYearId: null,
  grades: 0,
  sections: 0,
  students: 0,
  pricesThisYear: 0,
};
const grant = (
  resource: Grant["resource"],
  action: Grant["action"],
): Grant => ({
  resource,
  action,
  scopeType: "school",
  scopeId: null,
});
const owner: Grant[] = [
  grant("school_settings", "update"),
  grant("branches", "create"),
  grant("academic", "create"),
];

describe("setupProgress", () => {
  it("starts at the first step and advances with each fact", () => {
    const states = (f: SetupFacts) =>
      setupProgress(f, owner, ["core"]).items.map((i) => i.state);
    expect(states(none)).toEqual(["next", "todo", "todo", "todo", "todo"]);
    const a = { ...none, schoolProfileDone: true };
    expect(states(a)).toEqual(["done", "next", "todo", "todo", "todo"]);
    const b = { ...a, activeBranches: 1, currentYearId: "y" };
    expect(states(b)).toEqual(["done", "done", "done", "next", "todo"]);
    const c = { ...b, grades: 12, sections: 3 };
    const p = setupProgress(c, owner, ["core"]);
    expect(p.complete).toBe(true);
    expect(p.percent).toBe(100);
    expect(p.done).toBe(p.total);
  });

  it("marks only the first undone step as next, even if a later one is done", () => {
    const p = setupProgress({ ...none, grades: 5 }, owner, ["core"]);
    expect(p.items.map((i) => i.state)).toEqual([
      "next",
      "todo",
      "todo",
      "done",
      "todo",
    ]);
  });

  it("flags the steps a user may not do, and has no card for them", () => {
    const p = setupProgress(none, [grant("students", "view")], ["core"]);
    expect(p.items.every((i) => !i.canDo)).toBe(true);
    expect(canHelpSetup(p)).toBe(false);
    expect(canHelpSetup(setupProgress(none, owner, ["core"]))).toBe(true);
  });

  it("is left to those who may do what remains", () => {
    const onlySchool = [grant("school_settings", "update")];
    const p = setupProgress({ ...none, schoolProfileDone: true }, onlySchool, [
      "core",
    ]);
    expect(canHelpSetup(p)).toBe(false);
  });

  it("follows the modules: a step of an off module is not counted", () => {
    const extra: SetupStep = {
      id: "fees",
      title: "خطة الرسوم",
      description: "",
      href: "/fees",
      permission: { resource: "fees", action: "create" },
      module: "fees",
      isDone: (f) => f.pricesThisYear > 0,
    };
    const steps = [...setupSteps, extra];
    expect(setupProgress(none, owner, ["core"], steps).total).toBe(5);
    expect(setupProgress(none, owner, ["core", "fees"], steps).total).toBe(6);
  });
});

describe("stepsInWords", () => {
  it("agrees the noun with the count", () => {
    expect(stepsInWords(1)).toBe("خطوة واحدة");
    expect(stepsInWords(2)).toBe("خطوتان");
    expect(stepsInWords(5)).toBe("خمس خطوات");
    expect(stepsInWords(11)).toBe("11 خطوة");
  });
});
