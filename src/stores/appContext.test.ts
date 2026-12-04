import { beforeEach, describe, expect, it } from "vitest";
import { ALL_BRANCHES, toBranchFilter, useAppContext } from "./appContext";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

beforeEach(() => {
  localStorage.clear();
  useAppContext.setState({
    currentUserId: null,
    branch: null,
    academicYearId: null,
  });
});

describe("app context store", () => {
  it("resets the branch when the user changes", () => {
    const s = useAppContext.getState();
    s.setCurrentUser(A);
    s.setBranch(B);
    s.setAcademicYear(B);
    useAppContext.getState().setCurrentUser(B);
    expect(useAppContext.getState().branch).toBeNull();
    expect(useAppContext.getState().academicYearId).toBe(B);
  });

  it("persists only context fields", () => {
    useAppContext.getState().setCurrentUser(A);
    const raw = localStorage.getItem("tabshora.context") ?? "";
    expect(JSON.parse(raw).state).toEqual({
      currentUserId: A,
      branch: null,
      academicYearId: null,
    });
  });

  it("maps 'all branches' to a null filter", () => {
    expect(toBranchFilter(ALL_BRANCHES)).toBeNull();
    expect(toBranchFilter(A)).toBe(A);
  });
});
