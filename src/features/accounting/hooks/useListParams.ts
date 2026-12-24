import { useSearchParams } from "react-router";

/** The search, page and filters of a list, kept in the page's address. */
export function useListParams() {
  const [params, setParams] = useSearchParams();
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (!v) next.delete(k);
          else next.set(k, v);
        }
        if (!("page" in patch)) next.delete("page");
        return next;
      },
      { replace: true },
    );
  return {
    get: (key: string) => params.get(key),
    set,
    q: params.get("q") ?? "",
    page: Math.max(1, Number(params.get("page")) || 1),
    pageSize: Math.min(200, Math.max(1, Number(params.get("size")) || 20)),
  };
}
