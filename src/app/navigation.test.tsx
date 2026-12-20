import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import type { Grant } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import { useMe } from "@/hooks/queries";
import { UiProviders } from "@/test/render";
import { defaultEnabledModules } from "@/shared/modules";
import { grantsFor } from "@/shared/permissions";
import { navBlocks, navSections } from "./navigation";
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
    expect(sections.map((s) => s.id)).toEqual(["home", "finance", "students"]);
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
  });

  function Ready() {
    return useMe().isSuccess ? <span>ready</span> : null;
  }

  const renderAs = (userId: string) => {
    useAppContext.setState({
      currentUserId: userId,
      branch: "all",
      academicYearId: seed.scenarios.currentYear,
    });
    return render(
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter>
            <Ready />
            <SidebarNav />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>,
    );
  };

  it("hides finance and staff pages from a teacher", async () => {
    renderAs(seed.users.teacher);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    expect(
      within(nav).getByRole("link", { name: /^الطلاب$/ }),
    ).toBeInTheDocument();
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

  it("gives المسؤول المالي وشؤون الطلاب six plain links, no group titles", async () => {
    renderAs(seed.users.financeAffairs);
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    const nav = screen.getByRole("navigation", { name: "القائمة الرئيسية" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "الرئيسية",
      "تحصيل الرسوم",
      "تحصيل الشهر",
      "الصندوق",
      "الطلاب",
      "التقارير",
    ]);
    expect(within(nav).queryByRole("heading")).not.toBeInTheDocument();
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
    expect(blocks[0]?.items.map((i) => i.id)).toEqual(["dashboard"]);
    expect(
      blocks.find((b) => b.label === "تحصيل الرسوم")?.items.map((i) => i.id),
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
    expect(owner.length).toBeLessThanOrEqual(14);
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
      grant("cashboxes"),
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
