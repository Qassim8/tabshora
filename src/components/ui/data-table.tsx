import { useState, type ReactNode } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type OnChangeFn,
  type RowData,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  Columns3Icon,
  MoreHorizontalIcon,
} from "lucide-react";
import type { Paginated } from "@/shared/schemas";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Pagination } from "@/components/ui/pagination";
import { cn } from "@/lib/utils";

declare module "@tanstack/react-table" {
  // Must match the library's declaration, type parameters included.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Name in the columns menu and on mobile (defaults to a string header). */
    label?: string;
    /** "end" for numbers and amounts. */
    align?: "start" | "end";
    /** Applied to the column's cells (th and td). */
    className?: string;
  }
}

type RowAction<T> = {
  label: string;
  icon?: ReactNode;
  onSelect: (row: T) => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Visually separate from the actions before it. */
  separated?: boolean;
};

type DataTableProps<T> = {
  columns: ColumnDef<T>[];
  /** One server page. */
  data: Paginated<T>;
  getRowId: (row: T) => string;
  /** Screen-reader caption ("قائمة الطلاب"). */
  caption: string;

  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;

  /** Server-side sorting: the table only reports clicks. */
  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;

  /** Adds the "الأعمدة" menu (columns with enableHiding: false stay). */
  enableColumnHiding?: boolean;
  initialColumnVisibility?: VisibilityState;

  /** Adds a checkbox column. Keys are row ids. */
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;

  /** Actions per row, in a menu at the row's end. Return [] for none. */
  rowActions?: (row: T) => RowAction<T>[];

  /**
   * Clicking a row (outside its own links and buttons) calls this. Keep a real
   * link in one cell too: the row click is a convenience for the mouse.
   */
  onRowClick?: (row: T) => void;

  /** Below md, rows render as these cards instead of a scrolling table. */
  renderMobileCard?: (row: T, actions: ReactNode) => ReactNode;

  /** Placed before the columns menu, above the table. */
  toolbar?: ReactNode;
  /** Shown instead of rows when the page is empty. */
  empty?: ReactNode;
  /** A refetch is running: dim rows, keep them visible. */
  isFetching?: boolean;
  /** Fixed height with a sticky header (e.g. "70dvh"). */
  maxHeight?: string;
  className?: string;
};

const headerLabel = <T,>(def: ColumnDef<T>): string =>
  def.meta?.label ??
  (typeof def.header === "string" ? def.header : (def.id ?? ""));

/**
 * Table over one server page: paging and sorting are manual (the parent
 * fetches), with optional column hiding, row selection, row actions and
 * mobile cards.
 */
function DataTable<T>({
  columns,
  data,
  getRowId,
  caption,
  onPageChange,
  onPageSizeChange,
  sorting,
  onSortingChange,
  enableColumnHiding = false,
  initialColumnVisibility,
  rowSelection,
  onRowSelectionChange,
  rowActions,
  renderMobileCard,
  onRowClick,
  toolbar,
  empty,
  isFetching = false,
  maxHeight,
  className,
}: DataTableProps<T>) {
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
    initialColumnVisibility ?? {},
  );
  const selectable = rowSelection !== undefined;

  const allColumns: ColumnDef<T>[] = [
    ...(selectable ? [selectColumn<T>()] : []),
    ...columns,
    ...(rowActions ? [actionsColumn(rowActions)] : []),
  ];

  // TanStack Table returns non-memoizable functions; the React Compiler skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: data.items,
    columns: allColumns,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    rowCount: data.total,
    enableSorting: onSortingChange !== undefined,
    enableMultiSort: false,
    state: {
      sorting: sorting ?? [],
      columnVisibility,
      rowSelection: rowSelection ?? {},
    },
    onSortingChange,
    onColumnVisibilityChange: setColumnVisibility,
    enableRowSelection: selectable,
    onRowSelectionChange,
  });

  const rows = table.getRowModel().rows;
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide());

  const columnsMenu = enableColumnHiding && hideable.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-md:hidden">
          <Columns3Icon />
          الأعمدة
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>إظهار الأعمدة</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {hideable.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={c.getIsVisible()}
            onCheckedChange={(v) => c.toggleVisibility(v)}
            onSelect={(e) => e.preventDefault()}
          >
            {headerLabel(c.columnDef)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div
      data-slot="data-table"
      className={cn("grid gap-3", className)}
      aria-busy={isFetching || undefined}
    >
      {(toolbar || columnsMenu) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {toolbar}
          </div>
          {columnsMenu}
        </div>
      )}

      {rows.length === 0 && empty ? (
        empty
      ) : (
        <>
          <div
            className={cn(
              "relative overflow-auto rounded-xl border bg-card",
              renderMobileCard && "max-md:hidden",
            )}
            style={maxHeight ? { maxHeight } : undefined}
          >
            <table className="w-full caption-bottom text-body">
              <caption className="sr-only">{caption}</caption>
              <thead className="sticky top-0 z-10 bg-muted">
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id} className="border-b">
                    {group.headers.map((header) => {
                      const meta = header.column.columnDef.meta;
                      const sorted = header.column.getIsSorted();
                      const canSort = header.column.getCanSort();
                      const content = header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          );
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          aria-sort={
                            sorted === "asc"
                              ? "ascending"
                              : sorted === "desc"
                                ? "descending"
                                : canSort
                                  ? "none"
                                  : undefined
                          }
                          className={cn(
                            "h-10 px-4 text-start text-small font-medium whitespace-nowrap text-muted-foreground",
                            meta?.align === "end" && "text-end",
                            meta?.className,
                          )}
                        >
                          {canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="-mx-1.5 inline-flex items-center gap-1 rounded-sm px-1.5 py-1 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                            >
                              {content}
                              {sorted === "asc" ? (
                                <ArrowUpIcon className="size-3.5" />
                              ) : sorted === "desc" ? (
                                <ArrowDownIcon className="size-3.5" />
                              ) : (
                                <ArrowUpDownIcon className="size-3.5 opacity-40" />
                              )}
                            </button>
                          ) : (
                            content
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody
                className={cn("transition-opacity", isFetching && "opacity-60")}
              >
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={table.getVisibleLeafColumns().length}
                      className="h-24 text-center text-muted-foreground"
                    >
                      لا توجد نتائج
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr
                      key={row.id}
                      data-state={row.getIsSelected() ? "selected" : undefined}
                      onClick={
                        onRowClick
                          ? (e) => {
                              // Not when the click was on a control inside the row.
                              if (
                                (e.target as HTMLElement).closest(
                                  "a, button, input, label, [role=menuitem], [role=checkbox]",
                                )
                              )
                                return;
                              onRowClick(row.original);
                            }
                          : undefined
                      }
                      className={cn(
                        "border-b transition-colors last:border-0 hover:bg-muted/50 data-[state=selected]:bg-primary-subtle",
                        onRowClick && "cursor-pointer",
                      )}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const meta = cell.column.columnDef.meta;
                        return (
                          <td
                            key={cell.id}
                            className={cn(
                              "h-12 px-4 align-middle",
                              meta?.align === "end" && "tabular text-end",
                              meta?.className,
                            )}
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {renderMobileCard && (
            <ul
              className={cn("grid gap-3 md:hidden", isFetching && "opacity-60")}
              aria-label={caption}
            >
              {rows.map((row) => (
                <li key={row.id}>
                  {renderMobileCard(
                    row.original,
                    rowActions ? (
                      <RowActionsMenu row={row.original} actions={rowActions} />
                    ) : null,
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Pagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />
    </div>
  );
}

function selectColumn<T>(): ColumnDef<T> {
  return {
    id: "__select",
    enableSorting: false,
    enableHiding: false,
    meta: { className: "w-10" },
    header: ({ table }) => (
      <Checkbox
        aria-label="تحديد كل الصفوف في الصفحة"
        checked={
          table.getIsAllPageRowsSelected()
            ? true
            : table.getIsSomePageRowsSelected()
              ? "indeterminate"
              : false
        }
        onCheckedChange={(v) => table.toggleAllPageRowsSelected(v === true)}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        aria-label="تحديد الصف"
        checked={row.getIsSelected()}
        disabled={!row.getCanSelect()}
        onCheckedChange={(v) => row.toggleSelected(v === true)}
      />
    ),
  };
}

function actionsColumn<T>(
  rowActions: (row: T) => RowAction<T>[],
): ColumnDef<T> {
  return {
    id: "__actions",
    enableSorting: false,
    enableHiding: false,
    header: () => <span className="sr-only">إجراءات</span>,
    meta: { className: "w-12", align: "end" },
    cell: ({ row }) => (
      <RowActionsMenu row={row.original} actions={rowActions} />
    ),
  };
}

function RowActionsMenu<T>({
  row,
  actions,
}: {
  row: T;
  actions: (row: T) => RowAction<T>[];
}) {
  const list = actions(row);
  if (list.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label="إجراءات"
          noTooltip
          size="icon-sm"
          icon={<MoreHorizontalIcon />}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {list.map((a) => (
          <div key={a.label} className="contents">
            {a.separated && <DropdownMenuSeparator />}
            <DropdownMenuItem
              variant={a.destructive ? "destructive" : "default"}
              disabled={a.disabled}
              onSelect={() => a.onSelect(row)}
            >
              {a.icon}
              {a.label}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { DataTable, type DataTableProps, type RowAction };
