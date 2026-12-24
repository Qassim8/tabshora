import { Link } from "react-router";
import { MoneyText } from "@/components/ui/money-text";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { money } from "@/shared/money";
import {
  isLinkCell,
  isMoneyCell,
  type Cell,
  type ReportTable,
} from "../lib/reportTables";

const linkClass =
  "rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:inline-flex max-md:min-h-11 max-md:items-center";

function CellView({
  cell,
  onOpenReceipt,
}: {
  cell: Cell;
  onOpenReceipt?: (id: string) => void;
}) {
  if (cell === null) return null;
  if (isMoneyCell(cell))
    return <MoneyText value={money(cell.minor, cell.currency)} />;
  if (isLinkCell(cell)) {
    if (cell.receiptId && onOpenReceipt) {
      const id = cell.receiptId;
      return (
        <button type="button" className={linkClass} onClick={() => onOpenReceipt(id)}>
          {cell.text}
        </button>
      );
    }
    return cell.to ? (
      <Link to={cell.to} className={linkClass}>
        {cell.text}
      </Link>
    ) : (
      <>{cell.text}</>
    );
  }
  return <>{cell}</>;
}

/**
 * A report table on screen: scrolls inside its own box on a phone, money in
 * tabular digits, the total row bold. The same data prints and exports.
 */
export function ReportTableView({
  table,
  onOpenReceipt,
  emptyText = "لا شيء في هذه الفترة.",
}: {
  table: ReportTable;
  onOpenReceipt?: (id: string) => void;
  emptyText?: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      {table.title && (
        <h3 className="text-body font-semibold">{table.title}</h3>
      )}
      {table.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {table.headers.map((h, i) => (
                  <TableHead
                    key={h + i}
                    className={cn(
                      "whitespace-nowrap",
                      table.numeric[i] && "text-end",
                    )}
                  >
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((row, r) => (
                <TableRow key={r} className={cn(row.strong && "bg-muted/40 font-semibold")}>
                  {row.cells.map((cell, c) => (
                    <TableCell
                      key={c}
                      className={cn(
                        table.numeric[c] ? "text-end" : "align-top",
                      )}
                    >
                      <CellView cell={cell} onOpenReceipt={onOpenReceipt} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {table.note && (
        <p className="text-small text-muted-foreground">{table.note}</p>
      )}
    </div>
  );
}
