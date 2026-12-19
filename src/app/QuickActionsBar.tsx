import { Link, useNavigate } from "react-router";
import { useGrants } from "@/auth/usePermission";
import { useEnabledModules } from "@/hooks/useModule";
import { useCommandPalette } from "@/stores/commandPalette";
import { PAYER_SEARCH_ID, quickActionsFor, type QuickAction } from "./quickActions";

const tile =
  "flex min-h-16 items-center gap-3 rounded-xl border bg-card px-5 py-4 text-body font-medium shadow-xs transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-sm:w-full";

/** Big buttons for the most common jobs this user may do now. */
export function QuickActionsBar() {
  const grants = useGrants();
  const { enabled } = useEnabledModules();
  const openSearch = useCommandPalette((s) => s.setOpen);
  const navigate = useNavigate();
  const actions = quickActionsFor(grants, enabled);
  const run = (target: Exclude<QuickAction["target"], { route: string }>) => {
    if (target.command === "search") return openSearch(true);
    const field = document.getElementById(PAYER_SEARCH_ID);
    if (field instanceof HTMLInputElement) {
      field.scrollIntoView({ block: "center", behavior: "smooth" });
      field.focus({ preventScroll: true });
    } else void navigate("/families");
  };
  if (actions.length === 0) return null;
  return (
    <section aria-label="إجراءات سريعة" className="grid gap-3">
      <h2 className="text-title font-semibold">إجراءات سريعة</h2>
      <div className="flex flex-wrap gap-3 max-sm:grid">
        {actions.map((a) => {
          const Icon = a.icon;
          const target = a.target;
          const inner = (
            <>
              <span className="grid size-10 place-items-center rounded-lg bg-primary-subtle text-primary">
                <Icon aria-hidden className="size-5" />
              </span>
              {a.label}
            </>
          );
          return "route" in target ? (
            <Link key={a.key} to={target.route} className={tile}>
              {inner}
            </Link>
          ) : (
            <button
              key={a.key}
              type="button"
              className={tile}
              onClick={() => run(target)}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </section>
  );
}
