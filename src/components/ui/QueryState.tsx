import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { isAppError } from "@/shared/errors";

type QueryStateProps<T> = {
  query: UseQueryResult<T>;
  /** Treat this data as "nothing to show". */
  isEmpty?: (data: T) => boolean;
  emptyText?: string;
  loading?: ReactNode;
  children: (data: T) => ReactNode;
};

const box =
  "rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500";

/** loading / error / forbidden / empty / data, the same way on every page. */
export function QueryState<T>({
  query,
  isEmpty,
  emptyText = "لا توجد بيانات لعرضها",
  loading,
  children,
}: QueryStateProps<T>) {
  if (query.isPending) {
    return (
      loading ?? (
        <div className={box} role="status" aria-live="polite">
          جارٍ التحميل…
        </div>
      )
    );
  }
  if (query.isError) {
    const err = query.error;
    if (isAppError(err) && err.code === "forbidden") {
      return (
        <div className={box} role="alert">
          ليست لديك صلاحية لعرض هذه البيانات.
        </div>
      );
    }
    return (
      <div className={`${box} space-y-3`} role="alert">
        <p className="text-red-600">
          {err instanceof Error ? err.message : "حدث خطأ غير متوقع"}
        </p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 disabled:opacity-50"
        >
          {query.isFetching ? "جارٍ إعادة المحاولة…" : "إعادة المحاولة"}
        </button>
      </div>
    );
  }
  if (isEmpty?.(query.data)) return <div className={box}>{emptyText}</div>;
  return children(query.data);
}
