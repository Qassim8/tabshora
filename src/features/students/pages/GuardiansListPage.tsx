import { PageContainer } from "@/components/ui/page-container";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { useGuardians } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { GuardianListItem } from "@/shared/schemas";
import { PersonAvatar } from "../components/PersonAvatar";

type Sort = "fullName" | "childrenCount";
const SORT_OF: Record<string, Sort> = {
  fullName: "fullName",
  childrenCount: "childrenCount",
};

const parsePositive = (v: string | null, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export default function GuardiansListPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const page = parsePositive(params.get("page"), 1);
  const pageSize = [10, 20, 50, 100].includes(Number(params.get("size")))
    ? Number(params.get("size"))
    : 20;
  const sortBy: Sort =
    params.get("sort") === "childrenCount" ? "childrenCount" : "fullName";
  const sortDir = params.get("dir") === "desc" ? "desc" : "asc";

  const patch = (changes: Record<string, string | null>, keepPage = false) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === "") next.delete(k);
          else next.set(k, v);
        }
        if (!keepPage) next.delete("page");
        return next;
      },
      { replace: true },
    );

  const [text, setText] = useState(q);
  const debounced = useDebouncedValue(text.trim());
  useEffect(() => {
    if (debounced !== q) patch({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the typed text settles
  }, [debounced]);

  const guardians = useGuardians({
    page,
    pageSize,
    search: q || undefined,
    sortBy,
    sortDir,
  });
  const sorting: SortingState = [{ id: sortBy, desc: sortDir === "desc" }];

  const columns = useMemo<ColumnDef<GuardianListItem>[]>(
    () => [
      {
        id: "fullName",
        header: "ولي الأمر",
        enableHiding: false,
        cell: ({ row }) => (
          <Link
            to={`/guardians/${row.original.id}`}
            className="flex items-center gap-3 rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <PersonAvatar name={row.original.fullName} size="sm" />
            {row.original.fullName}
          </Link>
        ),
      },
      {
        id: "phone",
        header: "الهاتف",
        enableSorting: false,
        cell: ({ row }) => <PhoneText value={row.original.phone} />,
      },
      {
        id: "childrenCount",
        header: "عدد الأبناء",
        meta: { align: "end" },
        cell: ({ row }) => (
          <span className="tabular">{row.original.childrenCount}</span>
        ),
      },
      {
        id: "branches",
        header: "الفروع",
        enableSorting: false,
        cell: ({ row }) => row.original.branchNames.join("، ") || "—",
      },
    ],
    [],
  );

  return (
    <PageContainer>
      <PageHeader
        title="أولياء الأمور"
        description="ابحث برقم الهاتف أو الاسم لتصل إلى ولي الأمر وكل أبنائه."
      />
      <div className="grid gap-3">
        <Toolbar>
          <SearchField
            label="بحث بالاسم أو رقم الهاتف"
            value={text}
            onChange={setText}
          />
        </Toolbar>
        <QueryState query={guardians}>
          {(data) => (
            <DataTable
              caption="قائمة أولياء الأمور"
              columns={columns}
              data={data}
              getRowId={(g) => g.id}
              onPageChange={(p) => patch({ page: String(p) }, true)}
              onPageSizeChange={(n) => patch({ size: String(n) })}
              sorting={sorting}
              onSortingChange={(updater) => {
                const next = (
                  typeof updater === "function" ? updater(sorting) : updater
                )[0];
                patch({
                  sort: next ? (SORT_OF[next.id] ?? "fullName") : null,
                  dir: next?.desc ? "desc" : null,
                });
              }}
              isFetching={guardians.isFetching}
              onRowClick={(g) => void navigate(`/guardians/${g.id}`)}
              empty={
                <EmptyState
                  title={q ? "لا يوجد ولي أمر مطابق" : "لا يوجد أولياء أمور"}
                  description={
                    q
                      ? "جرّب رقماً أو اسماً آخر."
                      : "يُضاف ولي الأمر عند تسجيل الطالب."
                  }
                  action={
                    q ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setText("");
                          patch({ q: null });
                        }}
                      >
                        مسح البحث
                      </Button>
                    ) : undefined
                  }
                />
              }
              renderMobileCard={(g) => (
                <Link
                  to={`/guardians/${g.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <PersonAvatar name={g.fullName} />
                    <span className="grid min-w-0">
                      <span className="truncate font-medium">{g.fullName}</span>
                      <PhoneText
                        value={g.phone}
                        className="text-caption text-muted-foreground"
                      />
                    </span>
                  </span>
                  <span className="text-small text-muted-foreground">
                    <span className="tabular">{g.childrenCount}</span> أبناء
                  </span>
                </Link>
              )}
            />
          )}
        </QueryState>
      </div>
    </PageContainer>
  );
}
