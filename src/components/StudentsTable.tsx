import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import type { StudentListItem } from "@/shared/schemas";

type StudentsTableProps = {
  data: StudentListItem[];
  columns: ColumnDef<StudentListItem>[];
  /** Server-side paging. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  isFetching?: boolean;
};

const StudentsTable = ({
  data,
  columns,
  page,
  pageSize,
  total,
  onPageChange,
  isFetching = false,
}: StudentsTableProps) => {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // TanStack Table returns non-memoizable functions; the React Compiler skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount,
  });
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div
      className="overflow-hidden border border-slate-200 bg-white"
      aria-busy={isFetching}
    >
      <table className="w-full">
        <thead className="border-b border-slate-200 bg-slate-50">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  className="px-8 py-5 text-start text-sm font-semibold text-slate-500 uppercase"
                >
                  {flexRender(
                    header.column.columnDef.header,
                    header.getContext(),
                  )}
                </th>
              ))}
            </tr>
          ))}
        </thead>

        <tbody className={isFetching ? "opacity-60" : undefined}>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              className="border-b border-slate-100 transition hover:bg-slate-50"
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className="px-8 py-4 text-slate-700">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center justify-between bg-slate-50 p-5">
        <p className="text-sm text-slate-500">
          معروض {from} - {to} من اصل {total}
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            aria-label="الصفحة السابقة"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 transition-colors duration-200 hover:cursor-pointer hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <LuChevronRight />
          </button>

          <button
            type="button"
            aria-label="الصفحة التالية"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 transition-colors duration-200 hover:cursor-pointer hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <LuChevronLeft />
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudentsTable;
