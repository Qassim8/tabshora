import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { isAppError } from "@/shared/errors";
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
  NotFoundState,
} from "@/components/ui/states";

type QueryStateProps<T> = {
  query: UseQueryResult<T>;
  /** Treat this data as "nothing to show". */
  isEmpty?: (data: T) => boolean;
  /** Title of the default empty state. */
  emptyText?: string;
  /** Replace the default empty state (e.g. with a create action). */
  empty?: ReactNode;
  /** Replace the default skeleton. */
  loading?: ReactNode;
  /** Shown for a not_found error: the list to go back to, and what is missing. */
  notFound?: { backTo?: string; title?: string; description?: ReactNode };
  children: (data: T) => ReactNode;
};

/**
 * loading / error (retry) / forbidden / empty / data, the same way on every
 * page. Background refetches keep showing the data.
 */
function QueryState<T>({
  query,
  isEmpty,
  emptyText = "لا توجد بيانات لعرضها",
  empty,
  loading,
  notFound,
  children,
}: QueryStateProps<T>) {
  if (query.isPending) return loading ?? <LoadingState />;
  if (query.isError) {
    const err = query.error;
    if (isAppError(err) && err.code === "forbidden") return <ForbiddenState />;
    if (isAppError(err) && err.code === "not_found")
      return <NotFoundState {...notFound} />;
    return (
      <ErrorState
        description={err instanceof Error ? err.message : "حدث خطأ غير متوقع"}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (isEmpty?.(query.data)) return empty ?? <EmptyState title={emptyText} />;
  return children(query.data);
}

export { QueryState, type QueryStateProps };
