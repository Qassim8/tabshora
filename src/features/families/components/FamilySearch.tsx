import { useId, useState } from "react";
import { Link } from "react-router";
import { SearchIcon, XIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useFamilies } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { isSearchable } from "@/shared/payerNumber";
import { PAYER_SEARCH_ID } from "@/app/quickActions";
import { FamilyCard } from "./FamilyCard";

const SHOWN = 6;

/**
 * The home page's "who came?" box (DEC-028): type part of a guardian's or a
 * student's name, or of a phone number, and their cards appear as you type.
 */
export function FamilySearch() {
  const [q, setQ] = useState("");
  const search = useDebouncedValue(q.trim());
  const active = isSearchable(search);
  const results = useFamilies(
    { page: 1, pageSize: SHOWN, search: active ? search : undefined },
    { enabled: active },
  );
  const id = useId();
  const data = results.data;

  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h2 id={id} className="sr-only">
        البحث عن ولي أمر أو طالب
      </h2>
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id={PAYER_SEARCH_ID}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="ابحث باسم ولي الأمر أو الطالب أو رقم الهاتف أو رقم ولي الأمر"
          placeholder="الاسم أو الهاتف أو رقم ولي الأمر"
          autoComplete="off"
          className="h-14 w-full rounded-2xl border-2 bg-card ps-12 pe-12 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:text-lg [&::-webkit-search-cancel-button]:hidden"
        />
        {q && (
          <button
            type="button"
            aria-label="مسح البحث"
            onClick={() => setQ("")}
            className="absolute end-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <XIcon className="size-5" />
          </button>
        )}
      </div>
      {active && (
        <div aria-live="polite" className="grid gap-3">
          {results.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
            </div>
          ) : results.isError ? (
            <p className="rounded-xl border bg-card p-4 text-small">
              تعذّر البحث الآن. أعد المحاولة بعد قليل.
            </p>
          ) : data && data.items.length === 0 ? (
            <p className="rounded-xl border bg-card p-4 text-small text-muted-foreground">
              لا يوجد ولي أمر أو طالب بهذا الاسم أو الرقم. جرّب جزءاً من الاسم أو
              آخر أرقام الهاتف.
            </p>
          ) : data ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.items.map((f) => (
                  <FamilyCard key={f.familyAccountId} family={f} />
                ))}
              </div>
              {data.total > data.items.length && (
                <Link
                  to={`/families?q=${encodeURIComponent(search)}`}
                  className="justify-self-start rounded-sm text-small font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  عرض كل النتائج: {data.total}
                </Link>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
