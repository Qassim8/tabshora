import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import type { Student } from "@/shared/types/people";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";

type tableProps = {
  data: Student[];
  columns: ColumnDef<Student>[];
};

const StudentsTable = ({ data, columns }: tableProps) => {
  const table = useReactTable({
    data,
    columns,

    getCoreRowModel: getCoreRowModel(),

    getPaginationRowModel: getPaginationRowModel(),
  });
  return (
    <div className="overflow-hidden border border-slate-200 bg-white">
      <table className="w-full">
        {/* Header */}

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

        {/* Body */}

        <tbody>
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

      {/* Footer */}

      <div className="flex items-center justify-between bg-slate-50 p-5">
        <p className="text-sm text-slate-500">معروض 1 - 10 من اصل 170</p>

        <div className="flex gap-2">
          <button className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 transition-colors duration-200 hover:cursor-pointer hover:bg-white">
            <LuChevronRight />
          </button>

          <button className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 transition-colors duration-200 hover:cursor-pointer hover:bg-white">
            <LuChevronLeft />
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudentsTable;
