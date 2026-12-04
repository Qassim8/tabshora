import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import type { Student } from "../pages/Students";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";

type tableProps = {
  data: Student[];
  columns: ColumnDef<string | number | any>[];
};

const StudentsTable = ({ data, columns }: tableProps) => {
  const table = useReactTable({
    data,
    columns,

    getCoreRowModel: getCoreRowModel(),

    getPaginationRowModel: getPaginationRowModel(),
  });
  return (
    <div className="bg-white border border-slate-200 overflow-hidden">
      <table className="w-full">
        {/* Header */}

        <thead className="bg-slate-50 border-b border-slate-200">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  className="
                    px-8
                    py-5
                    text-start
                    text-sm
                    font-semibold
                    text-slate-500
                    uppercase
                  "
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
              className="
                border-b
                border-slate-100
                hover:bg-slate-50
                transition
              "
            >
              {row.getVisibleCells().map((cell) => (
                <td
                  key={cell.id}
                  className="
                    px-8
                    py-4
                    text-slate-700
                  "
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Footer */}

      <div className="flex justify-between items-center p-5 bg-slate-50">
        <p className="text-sm text-slate-500">معروض 1 - 10 من اصل 170</p>

        <div className="flex gap-2">
          <button
            className="
            flex
            justify-center
            items-center
              w-10
              h-10
              transition-colors
              duration-200
              rounded-xl
              border
              border-slate-200
              hover:bg-white
              hover:cursor-pointer
            "
          >
            <LuChevronRight />
          </button>

          <button
            className="
            flex
            justify-center
            items-center
              w-10
              h-10
              transition-colors
              duration-200
              rounded-xl
              border
              border-slate-200
              hover:bg-white
              hover:cursor-pointer
            "
          >
            <LuChevronLeft />
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudentsTable;
