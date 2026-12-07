import { PageContainer } from "@/components/ui/page-container";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LockIcon, PlayIcon } from "lucide-react";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { FilterSelect } from "@/components/ui/filter-select";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { Switch } from "@/components/ui/switch";
import { Toolbar } from "@/components/ui/toolbar";
import {
  queryKeys,
  useAssignSection,
  usePlatformAssignees,
  usePlatformQueue,
  usePlatforms,
} from "@/hooks/queries";
import type { PlatformQueueRow } from "@/shared/schemas";
import { PersonAvatar } from "../components/PersonAvatar";
import { PlatformEntryPanel } from "../components/PlatformEntryPanel";
import { PlatformSections } from "../components/PlatformSections";
import { IdentitySheet } from "../forms/IdentitySheet";
import { useClassOptions } from "../hooks/useClassOptions";
import {
  usePlatformEntryParams,
  type EntryStatusFilter,
} from "../hooks/usePlatformEntryParams";

const PAGE = 50;

const STATUS_OPTIONS: { value: EntryStatusFilter; label: string }[] = [
  { value: "pending", label: "لم يُدخل" },
  { value: "needs_fix", label: "يحتاج تصحيح" },
  { value: "entered", label: "تم إدخاله" },
  { value: "all", label: "الكل" },
];

function QueueRow({
  row,
  onOpen,
}: {
  row: PlatformQueueRow;
  onOpen: () => void;
}) {
  const locked = row.lockedByName !== null;
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
      <PersonAvatar
        name={row.fullName}
        photoAttachmentId={row.photoAttachmentId}
        size="sm"
      />
      <div className="grid min-w-0 flex-1">
        <span className="truncate font-medium">{row.fullName}</span>
        <span className="text-caption text-muted-foreground">
          <span className="tabular">{row.studentNumber}</span>
          {row.gradeName && row.sectionName
            ? ` · ${row.gradeName} - ${row.sectionName}`
            : ""}
        </span>
      </div>
      {row.missingCount > 0 && (
        <span className="text-small text-destructive">
          ينقص <span className="tabular">{row.missingCount}</span>
        </span>
      )}
      {locked && (
        <span className="text-warning-foreground flex items-center gap-1 text-small">
          <LockIcon aria-hidden className="size-3.5" />
          قيد الإدخال لدى {row.lockedByName}
        </span>
      )}
      <StatusBadge kind="registration" status={row.status} />
      <Button
        size="sm"
        variant={row.status === "entered" ? "ghost" : "outline"}
        disabled={locked}
        onClick={onOpen}
      >
        {row.status === "entered" ? "عرض" : "إدخال"}
      </Button>
    </li>
  );
}

export default function PlatformEntryPage() {
  const { params, update } = usePlatformEntryParams();
  const queryClient = useQueryClient();
  const canEdit = usePermission("update", "student_identity");
  const canAssign = usePermission("update", "external_platform");

  const platforms = usePlatforms();
  const active = (platforms.data ?? []).filter((p) => p.archivedAt === null);
  const platformId =
    params.platformId && active.some((p) => p.id === params.platformId)
      ? params.platformId
      : (active[0]?.id ?? null);

  const { stageOptions, gradeOptions, sectionOptions } = useClassOptions(
    params.stageId,
    params.gradeId,
  );
  const queue = usePlatformQueue(
    platformId
      ? {
          platformId,
          stageId: params.stageId ?? undefined,
          gradeId: params.gradeId ?? undefined,
          sectionId: params.sectionId ?? undefined,
          status:
            params.status === "pending" ||
            params.status === "needs_fix" ||
            params.status === "entered"
              ? params.status
              : undefined,
          mine: params.mine || undefined,
        }
      : null,
  );
  const assignees = usePlatformAssignees(canAssign);
  const assign = useAssignSection();

  const [limit, setLimit] = useState(PAGE);
  const [completing, setCompleting] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      (queue.data?.rows ?? []).filter(
        (r) => params.status !== "todo" || r.status !== "entered",
      ),
    [queue.data, params.status],
  );

  const onAssign = (sectionId: string, userId: string | null) => {
    if (!platformId) return;
    assign.mutate(
      { platformId, sectionId, userId },
      {
        onSuccess: () => toast.success("حُدّث تكليف الشعبة"),
        onError: (e) =>
          toast.error("تعذّر حفظ التكليف؛ حاول مرة أخرى", {
            description: e.message,
          }),
      },
    );
  };

  const firstOpen = rows.find(
    (r) => r.status !== "entered" && r.lockedByName === null,
  );

  const header = (
    <PageHeader
      title="مساعد الإدخال في المنصات الخارجية"
      description="انسخ بيانات كل طالب بالترتيب الذي تطلبه المنصة، وسجّل أنه أُدخل لينتقل إلى التالي."
      breadcrumb={[
        { label: "قائمة الطلاب", to: "/students" },
        { label: "مساعد الإدخال" },
      ]}
    />
  );

  return (
    <PageContainer>
      {header}
      <QueryState
        query={platforms}
        isEmpty={() => active.length === 0}
        empty={
          <EmptyState
            title="لا توجد منصات معرّفة"
            description="أضف المنصة وحقولها بترتيبها من صفحة «المنصات الخارجية» في الإعدادات."
          />
        }
      >
        {() => (
          <>
            <Toolbar className="w-full">
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                <Select
                  value={platformId ?? undefined}
                  onValueChange={(v) => update({ platformId: v })}
                >
                  <SelectTrigger
                    aria-label="المنصة"
                    className="col-span-2 w-full sm:w-56"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {active.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FilterSelect
                  label="المرحلة"
                  allLabel="كل المراحل"
                  value={params.stageId}
                  onChange={(stageId) => update({ stageId })}
                  options={stageOptions}
                />
                <FilterSelect
                  label="الصف"
                  allLabel="كل الصفوف"
                  value={params.gradeId}
                  onChange={(gradeId) => update({ gradeId })}
                  options={gradeOptions}
                />
                <FilterSelect
                  label="الشعبة"
                  allLabel="كل الشعب"
                  value={params.sectionId}
                  onChange={(sectionId) => update({ sectionId })}
                  options={sectionOptions}
                />
                <FilterSelect
                  label="الحالة"
                  allLabel="غير المُدخلين"
                  value={params.status === "todo" ? null : params.status}
                  onChange={(v) =>
                    update({
                      status:
                        STATUS_OPTIONS.find((o) => o.value === v)?.value ??
                        "todo",
                    })
                  }
                  options={STATUS_OPTIONS}
                />
                <div className="flex items-center gap-2">
                  <Switch
                    id="platform-mine"
                    checked={params.mine}
                    onCheckedChange={(mine) => update({ mine })}
                  />
                  <Label htmlFor="platform-mine">شعبي فقط</Label>
                </div>
              </div>
            </Toolbar>

            <QueryState query={queue} isEmpty={() => false}>
              {(data) => (
                <>
                  {params.studentId && platformId ? (
                    <PlatformEntryPanel
                      platformId={platformId}
                      studentId={params.studentId}
                      rows={rows}
                      canEdit={canEdit}
                      paused={completing !== null}
                      onSelect={(studentId) => update({ studentId })}
                      onComplete={setCompleting}
                    />
                  ) : (
                    <>
                      <section
                        aria-label="التقدّم الكلي"
                        className="grid gap-2 rounded-xl border bg-card p-5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="text-title font-semibold">
                            التقدّم الكلي
                          </h2>
                          <span className="tabular text-title font-semibold">
                            {data.total.percent}%
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="التقدّم الكلي"
                          aria-valuenow={data.total.percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-2 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className="h-full bg-primary"
                            style={{ width: `${data.total.percent}%` }}
                          />
                        </div>
                        <p className="text-small text-muted-foreground">
                          <span className="tabular">{data.total.entered}</span>{" "}
                          من <span className="tabular">{data.total.total}</span>{" "}
                          أُدخل ·{" "}
                          <span className="tabular">{data.total.pending}</span>{" "}
                          لم يُدخل ·{" "}
                          <span className="tabular">{data.total.needsFix}</span>{" "}
                          يحتاج تصحيحاً
                        </p>
                      </section>

                      <PlatformSections
                        sections={data.sections}
                        activeId={params.sectionId}
                        onPick={(sectionId) => update({ sectionId })}
                        assignees={canAssign ? (assignees.data ?? []) : null}
                        onAssign={onAssign}
                        assigning={assign.isPending}
                      />

                      <div className="grid gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-title font-semibold">
                            الطلاب{" "}
                            <span className="tabular text-body font-normal text-muted-foreground">
                              ({rows.length})
                            </span>
                          </h2>
                          {canEdit && firstOpen && (
                            <Button
                              onClick={() =>
                                update({ studentId: firstOpen.studentId })
                              }
                            >
                              <PlayIcon />
                              ابدأ الإدخال من أول طالب
                            </Button>
                          )}
                        </div>
                        {rows.length === 0 ? (
                          <EmptyState
                            title={
                              params.status === "todo"
                                ? "لا يوجد طلاب بانتظار الإدخال"
                                : "لا يوجد طلاب مطابقون"
                            }
                            description={
                              params.status === "todo"
                                ? "اكتمل إدخال هذه القائمة، أو غيّر التصفية."
                                : "غيّر التصفية."
                            }
                          />
                        ) : (
                          <>
                            <ul className="grid gap-2">
                              {rows.slice(0, limit).map((r) => (
                                <QueueRow
                                  key={r.studentId}
                                  row={r}
                                  onOpen={() =>
                                    update({ studentId: r.studentId })
                                  }
                                />
                              ))}
                            </ul>
                            {rows.length > limit && (
                              <Button
                                variant="outline"
                                className="justify-self-center"
                                onClick={() => setLimit((l) => l + PAGE)}
                              >
                                عرض المزيد ({rows.length - limit})
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </QueryState>
          </>
        )}
      </QueryState>

      {canEdit && (
        <IdentitySheet
          studentId={completing}
          onOpenChange={(open) => !open && setCompleting(null)}
          onSaved={() => {
            void queryClient.invalidateQueries({
              queryKey: queryKeys.platforms.all,
            });
            setCompleting(null);
          }}
        />
      )}
    </PageContainer>
  );
}
