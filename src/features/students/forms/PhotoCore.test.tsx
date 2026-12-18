import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { useUnsavedChanges } from "@/stores/unsavedChanges";
import { UiProviders } from "@/test/render";
import { EditStudentSheet } from "./EditStudentSheet";
import { RegisterStudentSheet } from "./RegisterStudentSheet";

// Cropping needs a canvas; the test stands in for the dialog and hands back a
// small JPEG, so the rest (upload, form value, save) is the real code.
vi.mock("./PhotoCropDialog", () => ({
  default: ({ onDone }: { onDone: (blob: Blob) => void }) => (
    <button
      type="button"
      onClick={() => onDone(new Blob(["jpeg"], { type: "image/jpeg" }))}
    >
      اعتماد القص
    </button>
  ),
}));

let seed: Seed;

beforeEach(() => {
  // Default modules: identity is OFF.
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
});

function renderUi(element: React.ReactNode) {
  const router = createMemoryRouter([{ path: "/", element }], {
    initialEntries: ["/"],
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <RouterProvider router={router} />
      </UiProviders>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe("the student photo is core, not identity", () => {
  it("is offered in registration with the identity module off", async () => {
    expect(seed.db.school.enabledModules).not.toContain("identity");
    // The photo sits in step 2 (the student): start there with a known payer.
    renderUi(
      <RegisterStudentSheet
        open
        onOpenChange={() => undefined}
        payerGuardianId={seed.db.familyAccounts[0]?.guardianId ?? null}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "رفع صورة" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("بيانات الهوية")).not.toBeInTheDocument();
  });

  it("uploads and saves from the edit sheet with identity off", async () => {
    const student = seed.db.students.find(
      (s) =>
        s.photoAttachmentId === null &&
        seed.db.enrollments.some(
          (e) =>
            e.studentId === s.id &&
            e.status === "active" &&
            e.branchId === seed.scenarios.branches.riyadh,
        ),
    );
    if (!student) throw new Error("no student");
    const user = renderUi(
      <EditStudentSheet
        studentId={student.id}
        onOpenChange={() => undefined}
      />,
    );
    await screen.findByRole("button", { name: "رفع صورة" });
    await user.upload(
      screen.getByLabelText("اختيار ملف الصورة"),
      new File(["png"], "me.png", { type: "image/png" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "اعتماد القص" }),
    );
    await screen.findByRole("button", { name: "تغيير الصورة" });
    await user.click(screen.getByRole("button", { name: /^حفظ/ }));

    await waitFor(() =>
      expect(
        seed.db.students.find((s) => s.id === student.id)?.photoAttachmentId,
      ).not.toBeNull(),
    );
  }, 20000);
});
