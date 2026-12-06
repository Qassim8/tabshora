import { beforeEach, describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { queryKeys, useCreatePayment, useStudents } from ".";

let seed: Seed;
let qc: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);

beforeEach(() => {
  seed = resetDb();
  qc = createQueryClient();
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
  setActorProvider(() => useAppContext.getState().currentUserId);
});

describe("query keys", () => {
  it("include user, branch and year so contexts never share cache", () => {
    const a = queryKeys.students.list(
      { userId: "u1", branchId: null, academicYearId: "y" },
      {},
    );
    const b = queryKeys.students.list(
      { userId: "u2", branchId: null, academicYearId: "y" },
      {},
    );
    expect(a).not.toEqual(b);
    expect(a.slice(0, 2)).toEqual(queryKeys.students.lists());
  });
});

describe("hooks", () => {
  it("loads students for the current context", async () => {
    const { result } = renderHook(() => useStudents({ pageSize: 10 }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toHaveLength(10);
    expect(result.current.data?.total).toBe(seed.db.students.length);
  });

  it("does not run without an academic year", () => {
    useAppContext.setState({ academicYearId: null });
    const { result } = renderHook(() => useStudents(), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("a payment invalidates the student lists", async () => {
    const list = renderHook(() => useStudents({ pageSize: 10 }), { wrapper });
    await waitFor(() => expect(list.result.current.isSuccess).toBe(true));
    const updatedBefore = list.result.current.dataUpdatedAt;

    const box = seed.db.cashboxes.find(
      (c) => c.branchId === seed.scenarios.branches.riyadh,
    );
    const { result } = renderHook(() => useCreatePayment(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        idempotencyKey: crypto.randomUUID(),
        familyAccountId: seed.scenarios.families.threeKids,
        cashboxId: box?.id ?? "",
        currency: "SAR",
        receivedOn: "2026-12-04",
        notes: null,
        lines: [
          {
            method: "cash",
            currency: "SAR",
            amountMinor: 1000,
            reference: null,
          },
        ],
        approve: true,
      }),
    );
    await waitFor(() =>
      expect(list.result.current.dataUpdatedAt).toBeGreaterThan(updatedBefore),
    );
  });
});
