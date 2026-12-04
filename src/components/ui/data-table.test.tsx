import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import type { Paginated } from "@/shared/schemas";
import { renderUi } from "@/test/render";
import { DataTable } from "./data-table";

type Row = { id: string; name: string };

const columns: ColumnDef<Row>[] = [
  { id: "name", accessorKey: "name", header: "الاسم" },
];

const pageOf = (
  page: number,
  pageSize: number,
  total: number,
): Paginated<Row> => {
  const start = (page - 1) * pageSize;
  const count = Math.max(0, Math.min(pageSize, total - start));
  return {
    page,
    pageSize,
    total,
    items: Array.from({ length: count }, (_, i) => ({
      id: String(start + i + 1),
      name: `طالب ${start + i + 1}`,
    })),
  };
};

describe("<DataTable>", () => {
  it("reports page changes and shows the range", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    renderUi(
      <DataTable
        caption="قائمة"
        columns={columns}
        data={pageOf(1, 20, 45)}
        getRowId={(r) => r.id}
        onPageChange={onPageChange}
      />,
    );

    expect(screen.getByText(/عرض/)).toHaveTextContent("عرض 1–20 من 45");
    expect(screen.getByText("صفحة 1 من 3")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(21); // header + 20

    expect(
      screen.getByRole("button", { name: "الصفحة السابقة" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "الصفحة التالية" }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    await user.click(screen.getByRole("button", { name: "الصفحة الأخيرة" }));
    expect(onPageChange).toHaveBeenLastCalledWith(3);
  });

  it("disables next on the last page and goes back", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    renderUi(
      <DataTable
        caption="قائمة"
        columns={columns}
        data={pageOf(3, 20, 45)}
        getRowId={(r) => r.id}
        onPageChange={onPageChange}
      />,
    );

    expect(screen.getByText(/عرض/)).toHaveTextContent("عرض 41–45 من 45");
    expect(
      screen.getByRole("button", { name: "الصفحة التالية" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "الصفحة السابقة" }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    await user.click(screen.getByRole("button", { name: "الصفحة الأولى" }));
    expect(onPageChange).toHaveBeenLastCalledWith(1);
  });

  it("reports sorting clicks without sorting locally", async () => {
    const user = userEvent.setup();
    let sorting: SortingState = [];
    const onSortingChange = vi.fn(
      (u: SortingState | ((s: SortingState) => SortingState)) => {
        sorting = typeof u === "function" ? u(sorting) : u;
      },
    );
    renderUi(
      <DataTable
        caption="قائمة"
        columns={columns}
        data={pageOf(1, 20, 45)}
        getRowId={(r) => r.id}
        onPageChange={() => undefined}
        sorting={sorting}
        onSortingChange={onSortingChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: /الاسم/ }));
    expect(onSortingChange).toHaveBeenCalledTimes(1);
    expect(sorting).toEqual([{ id: "name", desc: false }]);
    // Rows keep the server's order.
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("طالب 1");
  });

  it("shows the empty state instead of rows", () => {
    renderUi(
      <DataTable
        caption="قائمة"
        columns={columns}
        data={pageOf(1, 20, 0)}
        getRowId={(r) => r.id}
        onPageChange={() => undefined}
        empty={<p>لا يوجد طلاب مطابقون</p>}
      />,
    );
    expect(screen.getByText("لا يوجد طلاب مطابقون")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/عرض/)).toHaveTextContent("عرض 0–0 من 0");
  });
});
