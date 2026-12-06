import { PageContainer } from "@/components/ui/page-container";
import { useState } from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { usePlatforms } from "@/hooks/queries";
import { copyFormatLabels, platformSources } from "@/shared/platformEntry";
import type { ExternalPlatform } from "@/shared/schemas";
import { PlatformFormSheet } from "../forms/PlatformFormSheet";

export default function PlatformsAdminPage() {
  const platforms = usePlatforms();
  const canEdit = usePermission("update", "external_platform");
  // undefined = closed, null = new, otherwise editing.
  const [editing, setEditing] = useState<ExternalPlatform | null | undefined>(
    undefined,
  );

  return (
    <PageContainer>
      <PageHeader
        title="المنصات الخارجية"
        description="المنصات الحكومية أو منصات الاختبارات التي تُدخل المدرسة بيانات الطلاب فيها يدوياً، وحقولها بترتيبها."
        breadcrumb={[
          { label: "الإعدادات", to: "/settings" },
          { label: "المنصات الخارجية" },
        ]}
        actions={
          canEdit ? (
            <Button onClick={() => setEditing(null)}>
              <PlusIcon />
              منصة جديدة
            </Button>
          ) : undefined
        }
      />
      <QueryState
        query={platforms}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState
            title="لا توجد منصات بعد"
            description="أضف منصة وحدّد حقولها بالترتيب الذي تطلبه، ثم استخدم مساعد الإدخال."
            action={
              canEdit ? (
                <Button onClick={() => setEditing(null)}>
                  <PlusIcon />
                  منصة جديدة
                </Button>
              ) : undefined
            }
          />
        }
      >
        {(list) => (
          <ul className="grid gap-4 lg:grid-cols-2">
            {list.map((p) => (
              <li
                key={p.id}
                className="grid content-start gap-3 rounded-xl border bg-card p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="grid gap-0.5">
                    <h2 className="text-title font-semibold">{p.name}</h2>
                    <p className="text-small text-muted-foreground">
                      <span className="tabular">{p.fields.length}</span> حقلاً
                    </p>
                  </div>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`تعديل ${p.name}`}
                      onClick={() => setEditing(p)}
                    >
                      <PencilIcon />
                      تعديل
                    </Button>
                  )}
                </div>
                <ol className="grid gap-1 text-small">
                  {p.fields.map((f, i) => (
                    <li key={f.id} className="flex flex-wrap gap-x-2">
                      <span className="tabular w-6 text-muted-foreground">
                        {i + 1}
                      </span>
                      <span className="font-medium">{f.label}</span>
                      <span className="text-muted-foreground">
                        ← {platformSources[f.source].label}
                        {f.format !== "text" &&
                          ` (${copyFormatLabels[f.format]})`}
                      </span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {canEdit && editing !== undefined && (
        <PlatformFormSheet
          key={editing?.id ?? "new"}
          platform={editing}
          open
          onOpenChange={(open) => !open && setEditing(undefined)}
        />
      )}
    </PageContainer>
  );
}
