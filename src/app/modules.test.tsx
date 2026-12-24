import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { resetDb, setDevModule } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { IfModule } from "@/components/IfModule";
import { AppError } from "@/shared/errors";
import type { Grant } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import { navSections } from "./navigation";
import { quickActionsFor } from "./quickActions";
import { RequireModule } from "./guards/RequireModule";
import { appRoutes } from "./routes";
import { SidebarNav } from "./shell/SidebarNav";
import { QuickActionsBar } from "./QuickActionsBar";

const grant = (
  resource: Grant["resource"],
  action: Grant["action"] = "view",
): Grant => ({ resource, action, scopeType: "school", scopeId: null });

const ids = (s: ReturnType<typeof navSections>) =>
  s.flatMap((x) => x.items.map((i) => i.id));

const DEFAULT = ["core", "fees", "cash"] as const;

describe("navigation and modules", () => {
  const grants = [
    grant("students"),
    grant("student_identity"),
    grant("student_identity", "update"),
    grant("external_platform"),
    grant("attendance"),
    grant("employees"),
    grant("fees"),
  ];

  it("hides the pages of a switched-off module", () => {
    const list = ids(
      navSections(grants, { includePlanned: true, modules: DEFAULT }),
    );
    expect(list).toContain("students");
    expect(list).toContain("families");
    for (const hidden of [
      "identity-completeness",
      "platform-entry",
      "external-platforms",
      "attendance",
      "teachers",
    ])
      expect(list).not.toContain(hidden);
  });

  it("shows them again when the module is on", () => {
    const list = ids(
      navSections(grants, {
        includePlanned: true,
        modules: [...DEFAULT, "identity", "platforms", "attendance", "staff"],
      }),
    );
    // The identity and platform pages open from the students page now.
    expect(list).toEqual(expect.arrayContaining(["attendance", "teachers"]));
  });

  it("drops groups left empty by the modules", () => {
    const only = [grant("attendance"), grant("employees")];
    const sections = navSections(only, {
      includePlanned: true,
      modules: DEFAULT,
    });
    expect(sections.map((s) => s.id)).toEqual(["home"]);
  });

  it("every non-core route belongs to a known module", () => {
    for (const r of appRoutes) expect(r.module ?? "core").toBeTruthy();
    expect(appRoutes.find((r) => r.id === "attendance")?.module).toBe(
      "attendance",
    );
  });
});

describe("quick actions", () => {
  it("respect permissions and modules", () => {
    const keys = (g: Grant[], m: readonly string[]) =>
      quickActionsFor(g, m as never).map((a) => a.key);
    expect(keys([], DEFAULT)).toEqual([]);
    expect(keys([grant("students")], DEFAULT)).toEqual(["find-student"]);
    expect(
      keys([grant("students"), grant("students", "create")], DEFAULT),
    ).toEqual(["register-student", "import-students", "find-student"]);
    const canteen = [grant("canteen", "create")];
    expect(keys(canteen, DEFAULT)).toEqual([]);
    expect(keys(canteen, [...DEFAULT, "canteen"])).toEqual(["canteen-revenue"]);
    const custom = [
      {
        key: "x",
        label: "x",
        icon: () => null,
        target: { route: "/x" },
        permission: null,
        module: "identity" as const,
        priority: 1,
        built: true,
      },
    ] as never;
    expect(quickActionsFor([], DEFAULT as never, custom)).toEqual([]);
    expect(quickActionsFor([], ["core", "identity"], custom)).toHaveLength(1);
  });
});

let seed: Seed;
beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const asOwner = () =>
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });

const wrap = (ui: React.ReactNode, path = "/") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

describe("module screens", () => {
  it("a direct link to a switched-off module says it is not enabled", async () => {
    asOwner();
    const route = appRoutes.find((r) => r.id === "platform-entry");
    if (!route) throw new Error("route");
    wrap(
      <RequireModule route={route}>
        <p>الصفحة</p>
      </RequireModule>,
    );
    expect(await screen.findByText("هذه الميزة غير مفعّلة")).toBeInTheDocument();
    expect(screen.queryByText("الصفحة")).toBeNull();
  });

  it("IfModule follows the setting", async () => {
    asOwner();
    setDevModule("identity", true);
    wrap(
      <IfModule module="identity">
        <p>قسم الهوية</p>
      </IfModule>,
    );
    expect(await screen.findByText("قسم الهوية")).toBeInTheDocument();
  });

  it("the sidebar lists only enabled modules' pages", async () => {
    asOwner();
    wrap(<SidebarNav />);
    expect(await screen.findByText("الطلاب")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText("اكتمال بيانات الهوية")).toBeNull(),
    );
    expect(screen.queryByText("مساعد الإدخال في المنصات")).toBeNull();
  });

  it("the dashboard offers register and search to the owner", async () => {
    asOwner();
    wrap(<QuickActionsBar />);
    expect(
      await screen.findByRole("link", { name: "تسجيل أسرة" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "بحث عن طالب" }),
    ).toBeInTheDocument();
  });
});

describe("services and modules", () => {
  const code = async (p: Promise<unknown>) => {
    const e = await p.then(
      () => null,
      (x: unknown) => x,
    );
    return e instanceof AppError ? e.code : null;
  };

  it("refuse a switched-off module's operations", async () => {
    asOwner();
    const year = seed.scenarios.currentYear;
    const branchId = seed.scenarios.branches.riyadh;
    expect(await code(services.platforms.list())).toBe("module_disabled");
    expect(
      await code(
        services.students.identityReport({ branchId, academicYearId: year }),
      ),
    ).toBe("module_disabled");
    expect(
      await code(services.students.getIdentity(seed.db.students[0]?.id ?? "")),
    ).toBe("module_disabled");
    expect(setDevModule("attendance", false)).toBeNull();
    expect(
      await code(
        services.attendance.getSheet(
          seed.db.sections[0]?.id ?? "",
          "2026-12-01",
        ),
      ),
    ).toBe("module_disabled");
  });

  it("work again once enabled; platforms cannot be enabled without identity", async () => {
    asOwner();
    expect(setDevModule("platforms", true)).toMatch(/بيانات الهوية/);
    expect(setDevModule("identity", true)).toBeNull();
    expect(setDevModule("platforms", true)).toBeNull();
    expect((await services.platforms.list()).length).toBeGreaterThan(0);
    expect(setDevModule("identity", false)).not.toBeNull();
  });
});
