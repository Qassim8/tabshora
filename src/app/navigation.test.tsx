import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { SYSTEM_ROLES } from "@/shared/roles";
import { resetDb, setDevModule } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import type { Grant } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import { useUiStore } from "@/stores/ui";
import { useMe } from "@/hooks/queries";
import { UiProviders } from "@/test/render";
import { defaultEnabledModules } from "@/shared/modules";
import { grantsFor } from "@/shared/permissions";
import {
  activeChildId,
  navBlocks,
  navChildren,
  navItem,
  navSections,
} from "./navigation";
import { appRoutes } from "./routes";
import { SidebarNav } from "./shell/SidebarNav";

const grant = (resource: Grant["resource"]): Grant => ({
  resource,
  action: "view",
  scopeType: "school",
  scopeId: null,
});

const ids = (sections: ReturnType<typeof navSections>) =>
  sections.flatMap((s) => s.items.map((i) => i.id));

describe("navSections", () => {
  it("shows only pages without a permission to a user with no grants", () => {
    expect(ids(navSections([], { includePlanned: false }))).toEqual([
      "dashboard",
    ]);
  });

  it("drops the branch-only pages for a school with one branch, and keeps them otherwise", () => {
    const grants = [
      grant("branches"),
      { ...grant("branches"), action: "update" as const },
    ];
    expect(ids(navSections(grants))).toContain("branches");
    expect(ids(navSections(grants, { singleBranch: true }))).not.toContain(
      "branches",
    );
  });

  it("adds the pages a grant opens, in the §15 group order", () => {
    const sections = navSections([grant("students"), grant("fees")], {
      includePlanned: false,
    });
    expect(sections.map((s) => s.id)).toEqual(["home", "students", "finance"]);
    expect(ids(sections)).toContain("students");
    expect(ids(sections)).toContain("families");
    expect(ids(sections)).not.toContain("teachers");
  });

  it("lists the setup pages for those who manage them, not the settings index", () => {
    const manage = (r: Grant["resource"]): Grant => ({
      ...grant(r),
      action: "update",
    });
    expect(
      ids(navSections([grant("academic")], { includePlanned: false })),
    ).not.toContain("academic-years");
    const list = ids(
      navSections(
        [
          grant("academic"),
          manage("academic"),
          grant("school_settings"),
          manage("school_settings"),
        ],
        { includePlanned: false },
      ),
    );
    expect(list).toEqual(
      expect.arrayContaining([
        "academic-years",
        "academic-structure",
        "academic-sections",
        "school-settings",
      ]),
    );
    expect(list).not.toContain("settings");
  });

  it("never lists planned pages outside development", () => {
    const all = [grant("payments"), grant("enrollments")];
    expect(ids(navSections(all, { includePlanned: false }))).not.toContain(
      "enrollments",
    );
    expect(ids(navSections(all, { includePlanned: true }))).toEqual(
      expect.arrayContaining(["payments", "enrollments"]),
    );
  });

  it("keeps detail pages out of the menu", () => {
    expect(
      ids(navSections([grant("students")], { includePlanned: true })),
    ).not.toContain("student-profile");
  });
});

describe("<SidebarNav> per user", () => {
  let seed: Seed;

  beforeEach(() => {
    seed = resetDb("all");
    setActorProvider(() => useAppContext.getState().currentUserId);
    useUiStore.setState({ foldedNav: [] });
  });

  function Ready() {
    return useMe().isSuccess ? <span>ready</span> : null;
  }

  const renderAs = (userId: string, path = "/", collapsed = false) => {
    useAppContext.setState({
      currentUserId: userId,
      branch: "all",
      academicYearId: seed.scenarios.currentYear,
    });
    return render(
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter initialEntries={[path]}>
            <Ready />
            <SidebarNav collapsed={collapsed} />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>,
    );
  };

  it("hides finance and staff pages from a teacher", async () => {
    renderAs(seed.users.teacher);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    // Without the fees there is nothing to group: one plain link.
    expect(
      within(nav).getByRole("link", { name: /^الطلاب$/ }),
    ).toHaveAttribute("href", "/students");
    expect(within(nav).queryByRole("button")).not.toBeInTheDocument();
    expect(
      within(nav).queryByRole("link", { name: "أولياء الأمور" }),
    ).not.toBeInTheDocument();
    expect(
      within(nav).getByRole("link", { name: /الحضور/ }),
    ).toBeInTheDocument();
    expect(
      within(nav).queryByRole("link", { name: /^تحصيل الرسوم$/ }),
    ).not.toBeInTheDocument();
    expect(
      within(nav).queryByRole("link", { name: /المعلمون/ }),
    ).not.toBeInTheDocument();
    expect(within(nav).queryByText("الرواتب")).not.toBeInTheDocument();
  });

  it("shows them to the owner", async () => {
    renderAs(seed.users.owner);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    expect(
      within(nav).getByRole("link", { name: /^تحصيل الرسوم$/ }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole("link", { name: /المعلمون/ }),
    ).toBeInTheDocument();
  });

  it("gives المسؤول المالي وشؤون الطلاب six items, «الطلاب» folding over two, no group titles", async () => {
    renderAs(seed.users.financeAffairs);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "الرئيسية",
      "قائمة الطلاب",
      "أولياء الأمور",
      "تحصيل الرسوم",
      "تحصيل الشهر",
      "المصروفات",
      "التقارير",
    ]);
    expect(
      within(nav).getByRole("button", { name: "الطلاب" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      within(nav).getByRole("link", { name: "أولياء الأمور" }),
    ).toHaveAttribute("href", "/students?tab=guardians");
    expect(within(nav).queryByRole("heading")).not.toBeInTheDocument();
  });

  const current = (nav: HTMLElement) =>
    within(nav)
      .queryAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page")
      .map((a) => a.textContent);

  const menuAt = async (path: string, collapsed = false) => {
    renderAs(seed.users.financeAffairs, path, collapsed);
    await screen.findByRole("link", { name: "أولياء الأمور" });
    return screen.getByRole("navigation", { name: "القائمة الرئيسية" });
  };

  it.each([
    ["/students", ["قائمة الطلاب"]],
    ["/students?tab=guardians", ["أولياء الأمور"]],
    ["/students?tab=other", ["قائمة الطلاب"]],
    ["/students/abc", ["قائمة الطلاب"]],
    ["/families", ["تحصيل الرسوم"]],
  ])("marks only the current link at %s", async (path, expected) => {
    expect(current(await menuAt(path))).toEqual(expected);
  });

  it("follows the tab when a link is pressed, and folds and unfolds", async () => {
    const user = userEvent.setup();
    const nav = await menuAt("/students");
    await user.click(within(nav).getByRole("link", { name: "أولياء الأمور" }));
    expect(current(nav)).toEqual(["أولياء الأمور"]);
    const toggle = within(nav).getByRole("button", { name: "الطلاب" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      within(nav).queryByRole("link", { name: "أولياء الأمور" }),
    ).not.toBeInTheDocument();
    // Folded over the current page, the item itself looks current.
    expect(toggle).toHaveClass("bg-sidebar-accent");
    await user.click(toggle);
    expect(
      within(nav).getByRole("link", { name: "أولياء الأمور" }),
    ).toBeInTheDocument();
    expect(toggle).not.toHaveClass("bg-sidebar-accent");
  });

  it("keeps both views reachable as icons when the sidebar is collapsed", async () => {
    const nav = await menuAt("/students?tab=guardians", true);
    expect(
      within(nav).getByRole("link", { name: "قائمة الطلاب" }),
    ).toHaveAttribute("href", "/students");
    expect(current(nav)).toEqual(["أولياء الأمور"]);
    expect(within(nav).queryByRole("button")).not.toBeInTheDocument();
  });

  it("has no «أولياء الأمور» with the fees module off", async () => {
    setDevModule("fees", false);
    renderAs(seed.users.financeAffairs);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    await waitFor(() =>
      expect(
        within(nav).queryByRole("link", { name: "أولياء الأمور" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      within(nav).getByRole("link", { name: "الطلاب" }),
    ).toBeInTheDocument();
  });
});

describe("the links under «الطلاب» (DEC-043)", () => {
  const students = appRoutes.find((r) => r.id === "students")!;
  const titles = (grants: Grant[], modules?: ("core" | "fees")[]) =>
    navChildren(students, grants, modules).map((c) => c.title);

  it("need the fees permission and module for «أولياء الأمور»", () => {
    const both = [grant("students"), grant("fees")];
    expect(titles(both, ["core", "fees"])).toEqual([
      "قائمة الطلاب",
      "أولياء الأمور",
    ]);
    // A group of one is no group: the item stays a plain link.
    expect(titles([grant("students")], ["core", "fees"])).toEqual([]);
    expect(titles(both, ["core"])).toEqual([]);
  });

  it("do not count «الطلاب» as more than one item of the menu", () => {
    expect(
      ids(navSections([grant("students"), grant("fees")])).filter((id) =>
        id.startsWith("students"),
      ),
    ).toEqual(["students"]);
  });

  it("are current nowhere outside the students pages", () => {
    const children = students.children ?? [];
    const at = (pathname: string, search = "") =>
      activeChildId(students, children, { pathname, search });
    expect(at("/students-report")).toBeNull();
    expect(at("/", "?tab=guardians")).toBeNull();
    // A detail page's own «?tab=» is not the list's tab.
    expect(at("/students/abc", "?tab=guardians")).toBe("students-list");
  });
});

describe("navBlocks", () => {
  it("keeps titles only for groups of several links when the menu is long", () => {
    const blocks = navBlocks(
      navSections(
        [
          grant("students"),
          grant("fees"),
          grant("academic"),
          { ...grant("academic"), action: "update" },
          grant("school_settings"),
          { ...grant("school_settings"), action: "update" },
        ],
        { includePlanned: false },
      ),
    );
    expect(blocks[0]?.label).toBeNull();
    // «الطلاب» is alone in its group: it needs no title over it.
    expect(blocks[0]?.items.map((i) => i.id)).toEqual([
      "dashboard",
      "students",
    ]);
    expect(
      blocks.find((b) => b.label === "الرسوم")?.items.map((i) => i.id),
    ).toEqual(["families", "month-collection"]);
    expect(blocks.find((b) => b.label === "الشؤون الأكاديمية")).toBeDefined();
  });
});

describe("each role's menu stays small (DEC-031)", () => {
  const menuOf = (who: keyof Seed["users"]) => {
    const seed = resetDb("all");
    const { db } = seed;
    const grants = grantsFor(
      seed.users[who],
      db.userRoles,
      db.roles,
      db.permissions,
    );
    return ids(
      navSections(grants, {
        includePlanned: false,
        folded: true,
        modules: new Set(defaultEnabledModules()),
      }),
    );
  };

  it("the owner gets reports and users on top of the collection and setup pages", () => {
    const owner = menuOf("owner");
    expect(owner).toEqual(expect.arrayContaining(["reports", "users"]));
    expect(owner.length).toBeLessThanOrEqual(16);
  });

  it("the books are the owner's and the accountant's; who only sees the expenses gets «المصروفات» (DEC-050)", () => {
    const accounting = appRoutes.find((r) => r.id === "accounting")!;
    const seed = resetDb("all");
    const itemOf = (who: keyof Seed["users"]) =>
      navItem(
        accounting,
        grantsFor(
          seed.users[who],
          seed.db.userRoles,
          seed.db.roles,
          seed.db.permissions,
        ),
        defaultEnabledModules(),
      );
    for (const who of ["owner", "accountant"] as const) {
      expect(menuOf(who)).toContain("accounting");
      expect(itemOf(who)).toMatchObject({
        title: "المحاسبة",
        to: "/accounting",
      });
    }
    for (const who of ["branchManager", "financeAffairs"] as const) {
      expect(menuOf(who)).toContain("accounting");
      expect(itemOf(who)).toMatchObject({
        title: "المصروفات",
        to: "/accounting?tab=expenses",
      });
    }
    for (const who of ["studentAffairs", "teacher"] as const)
      expect(menuOf(who)).not.toContain("accounting");
  });

  it("has no «الصندوق» for anyone (DEC-050)", () => {
    expect(appRoutes.map((r) => r.path)).not.toContain("/cash");
    expect(appRoutes.map((r) => r.title)).not.toContain("الصندوق");
  });

  it("keeps what belongs together side by side, the student first and the setup last", () => {
    const list = menuOf("owner");
    const inOrder = [
      "dashboard",
      "students",
      "families",
      "month-collection",
      "payments",
      "accounting",
      "canteen",
      "reports",
      "academic-years",
      "school-settings",
    ].map((id) => list.indexOf(id));
    expect(inOrder).not.toContain(-1);
    expect(inOrder).toEqual([...inOrder].sort((a, b) => a - b));
  });

  it("only the owner, the general manager and the accountant get «المقصف» (DEC-049)", () => {
    for (const who of ["owner", "accountant"] as const)
      expect(menuOf(who)).toContain("canteen");
    for (const who of [
      "branchManager",
      "financeAffairs",
      "studentAffairs",
      "teacher",
    ] as const)
      expect(menuOf(who)).not.toContain("canteen");
    // No demo user is a general manager: the role itself.
    const manager = SYSTEM_ROLES.find((r) => r.key === "general_manager")!;
    const grants = manager.grants.flatMap(([resource, actions]) =>
      actions.map((action) => ({
        resource,
        action,
        scopeType: "school" as const,
        scopeId: null,
      })),
    );
    expect(
      ids(
        navSections(grants, {
          includePlanned: false,
          folded: true,
          modules: new Set(defaultEnabledModules()),
        }),
      ),
    ).toContain("canteen");
  });

  it("the branch manager has reports but not users or setup", () => {
    const list = menuOf("branchManager");
    expect(list).toContain("reports");
    expect(list).not.toContain("users");
    expect(list).not.toContain("school-settings");
  });

  it("the collectors have no users page, and only the finance clerk has reports", () => {
    for (const who of [
      "financeAffairs",
      "studentAffairs",
      "teacher",
    ] as const) {
      const list = menuOf(who);
      expect(list).not.toContain("users");
      expect(list.includes("reports")).toBe(who === "financeAffairs");
      expect(list.length).toBeLessThanOrEqual(6);
    }
  });

  it("folds the receipts out of the clerk's menu, which «تحصيل الشهر» made one too long", () => {
    const grants = [
      grant("fees"),
      grant("payments"),
      grant("students"),
      grant("expenses"),
      grant("reports"),
    ];
    // The sidebar asks to fold: seven links become six, without the receipts.
    const folded = ids(navSections(grants, { folded: true }));
    expect(folded).not.toContain("payments");
    expect(folded).toContain("month-collection");
    expect(folded.length).toBe(6);
    // Not asked to fold (the command palette, the owner's grouped menu): kept.
    expect(ids(navSections(grants))).toContain("payments");
  });
});
