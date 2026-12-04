import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { useMe } from "@/hooks/queries";
import { Can } from "./Can";

let seed: Seed;

beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
});

function Probe() {
  const me = useMe();
  return (
    <>
      {me.isSuccess && <span>ready</span>}
      <Can action="cancel" resource="payments" fallback={<span>no</span>}>
        <span>yes</span>
      </Can>
      <Can
        action="cancel"
        resource="payments"
        scope={{ branchId: seed.scenarios.branches.international }}
        fallback={<span>no-int</span>}
      >
        <span>yes-int</span>
      </Can>
    </>
  );
}

const renderAs = (userId: string) => {
  useAppContext.setState({
    currentUserId: userId,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
};

describe("<Can>", () => {
  it("owner can cancel receipts everywhere", async () => {
    renderAs(seed.users.owner);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    expect(screen.getByText("yes")).toBeInTheDocument();
    expect(screen.getByText("yes-int")).toBeInTheDocument();
  });

  it("accountant can cancel only in assigned branches", async () => {
    renderAs(seed.users.accountant);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    expect(screen.getByText("yes")).toBeInTheDocument();
    expect(screen.getByText("no-int")).toBeInTheDocument();
  });

  it("teacher sees the fallback", async () => {
    renderAs(seed.users.teacher);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    expect(screen.getByText("no")).toBeInTheDocument();
  });
});
