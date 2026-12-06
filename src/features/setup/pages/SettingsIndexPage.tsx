import { Link } from "react-router";
import { ChevronLeftIcon } from "lucide-react";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { useGrants } from "@/auth/usePermission";
import { navSections } from "@/app/navigation";
import { useEnabledModules } from "@/hooks/useModule";

/** The groups whose pages are setup: shown here as cards. */
const SETUP_GROUPS = ["settings", "academic"] as const;

/**
 * Index of the setup pages the user may open (school, branches, years,
 * structure, sections…). Built from the routes, so a new page appears here
 * once it is registered, and only for those allowed to see it.
 */
export default function SettingsIndexPage() {
  const grants = useGrants();
  const { enabled } = useEnabledModules();
  const sections = navSections(grants, { modules: enabled })
    .filter((s) => (SETUP_GROUPS as readonly string[]).includes(s.id))
    .map((s) => ({
      ...s,
      items: s.items.filter((r) => r.description !== undefined),
    }))
    .filter((s) => s.items.length > 0);

  return (
    <PageContainer>
      <PageHeader
        title="الإعدادات"
        description="تجهيز المدرسة: بياناتها وفروعها وأعوامها وهيكلها الأكاديمي."
      />
      {sections.length === 0 ? (
        <EmptyState
          title="لا توجد إعدادات متاحة لحسابك"
          description="اطلب الصلاحية من مالك المدرسة إن كنت تحتاج إلى تعديل الإعدادات."
        />
      ) : (
        sections.map((section) => (
          <section key={section.id} className="grid gap-3">
            <h2 className="text-title font-semibold">{section.label}</h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {section.items.map((route) => (
                <li key={route.id}>
                  <Link
                    to={route.path}
                    className="group flex h-full items-start gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span
                      aria-hidden
                      className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary [&_svg]:size-5"
                    >
                      <route.icon />
                    </span>
                    <span className="grid min-w-0 flex-1 gap-1">
                      <span className="font-semibold">{route.title}</span>
                      <span className="text-small text-muted-foreground">
                        {route.description}
                      </span>
                    </span>
                    <ChevronLeftIcon
                      aria-hidden
                      className="mt-1 size-4 shrink-0 text-muted-foreground ltr:rotate-180"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </PageContainer>
  );
}
