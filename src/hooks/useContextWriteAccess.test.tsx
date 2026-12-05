import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { useContextWriteAccess } from "./useContextWriteAccess";

let seed: Seed;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={createQueryClient()}>
    {children}
  </QueryClientProvider>
);

beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const setContext = (branch: "all" | string) =>
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch,
    academicYearId: seed.scenarios.currentYear,
  });

describe("useContextWriteAccess", () => {
  it("allows branch-owned creation on a specific branch", async () => {
    setContext(seed.scenarios.branches.riyadh);
    const { result } = renderHook(
      () => useContextWriteAccess({ needsBranch: true }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.canWrite).toBe(true));
  });

  it("blocks branch-owned creation on 'all branches' with the reason", async () => {
    setContext("all");
    const { result } = renderHook(
      () => useContextWriteAccess({ needsBranch: true }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.reason).toBe("اختر فرعاً محدداً لإضافة البيانات"),
    );
    expect(result.current.canWrite).toBe(false);
  });

  it("does not need a branch for edits", async () => {
    setContext("all");
    const { result } = renderHook(() => useContextWriteAccess(), { wrapper });
    await waitFor(() => expect(result.current.canWrite).toBe(true));
  });

  it("is read-only in an archived year, with the year in the reason", async () => {
    useAppContext.setState({
      currentUserId: seed.users.owner,
      branch: seed.scenarios.branches.riyadh,
      academicYearId: seed.scenarios.previousYear,
    });
    const { result } = renderHook(() => useContextWriteAccess(), { wrapper });
    await waitFor(() => expect(result.current.reason).toMatch(/مؤرشف/));
    expect(result.current.canWrite).toBe(false);
  });
});
