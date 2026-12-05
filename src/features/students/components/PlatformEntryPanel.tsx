import { useEffect, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  PencilIcon,
  SkipForwardIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import {
  useMarkRegistration,
  usePlatformEntry,
  usePlatformLock,
} from "@/hooks/queries";
import { copyText, isMacLike } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { isAppError } from "@/shared/errors";
import {
  copyShortcutIndex,
  enterMeansNext,
  nextInQueue,
  platformSources,
  platformValue,
  shortcutLabel,
} from "@/shared/platformEntry";
import type {
  Id,
  PlatformEntry,
  PlatformQueueRow,
  RegistrationStatus,
} from "@/shared/schemas";
import { PersonAvatar } from "./PersonAvatar";

/** The lock is renewed well before it expires (see LOCK_MINUTES). */
const RENEW_MS = 4 * 60_000;

type PanelProps = {
  platformId: Id;
  studentId: Id;
  /** The queue as shown, in order: "next" follows it. */
  rows: readonly PlatformQueueRow[];
  /** Who can fix missing data; also who can mark. */
  canEdit: boolean;
  onSelect: (studentId: Id | null) => void;
  /** Opens the identity sheet for this student ("إكمال الآن"). */
  onComplete: (studentId: Id) => void;
  /** True while a sheet is open on top: keys must not act. */
  paused: boolean;
};

/**
 * One student, field by field, in the order of the external platform: a copy
 * button for each value, then "entered → next". The student is locked for
 * colleagues while this is open.
 */
export function PlatformEntryPanel(props: PanelProps) {
  const entry = usePlatformEntry(props.platformId, props.studentId);
  return (
    <QueryState query={entry} notFound={{ title: "الطالب غير موجود" }}>
      {(data) => <EntryBody key={data.studentId} data={data} {...props} />}
    </QueryState>
  );
}

function EntryBody({
  data,
  platformId,
  studentId,
  rows,
  canEdit,
  onSelect,
  onComplete,
  paused,
}: PanelProps & { data: PlatformEntry }) {
  const mark = useMarkRegistration();
  const lock = usePlatformLock();
  const [lockedMessage, setLockedMessage] = useState<string | null>(null);
  const [reference, setReference] = useState(
    data.registration?.externalReference ?? "",
  );
  const [fixing, setFixing] = useState(data.registration?.status === "needs_fix");
  const [note, setNote] = useState(data.registration?.note ?? "");
  const [noteError, setNoteError] = useState<string | null>(null);
  const mac = isMacLike();

  const index = rows.findIndex((r) => r.studentId === studentId);
  const row = rows[index];
  const prevId = index > 0 ? (rows[index - 1]?.studentId ?? null) : null;
  const nextId = index >= 0 ? (rows[index + 1]?.studentId ?? null) : null;

  /* ---- soft lock: take it, keep it, give it back ---- */
  const acquire = lock.acquire.mutateAsync;
  const release = lock.release.mutate;
  useEffect(() => {
    if (!canEdit) return;
    let active = true;
    const take = () =>
      acquire({ platformId, studentId }).then(
        () => active && setLockedMessage(null),
        (e: unknown) =>
          active &&
          setLockedMessage(
            isAppError(e) && e.code === "conflict"
              ? e.message
              : "تعذّر حجز الطالب",
          ),
      );
    void take();
    const timer = setInterval(() => void take(), RENEW_MS);
    return () => {
      active = false;
      clearInterval(timer);
      release({ platformId, studentId });
    };
  }, [acquire, release, platformId, studentId, canEdit]);

  const blocked = lockedMessage !== null || !canEdit;
  const ctx = data.context;
  const fields = data.platform.fields.map((f) => ({
    field: f,
    value: platformValue(f, ctx),
  }));
  const missing = fields.filter((f) => f.value === null && f.field.required);

  const copyField = async (i: number) => {
    const item = fields[i];
    if (!item) return;
    if (item.value === null) {
      toast.error(`«${item.field.label}» ناقص`, {
        description: "أكمل البيانات أولاً ثم انسخ.",
      });
      return;
    }
    if (await copyText(item.value)) {
      toast.success(`نُسخ: ${item.field.label}`, { duration: 1500 });
    } else {
      toast.error("تعذّر النسخ", { description: "انسخ القيمة يدوياً." });
    }
  };

  const goNext = () => {
    const next = nextInQueue(rows, studentId);
    if (next) onSelect(next);
    else {
      toast.info("انتهت القائمة", { description: "لا طلاب آخرين للإدخال." });
      onSelect(null);
    }
  };

  const save = async (status: RegistrationStatus) => {
    if (mark.isPending || blocked) return;
    if (status === "needs_fix" && note.trim() === "") {
      setNoteError("اكتب سبب الحاجة إلى التصحيح");
      return;
    }
    try {
      await mark.mutateAsync({
        platformId,
        studentId,
        input: {
          status,
          externalReference: reference.trim() || null,
          note: status === "needs_fix" ? note.trim() : null,
        },
      });
      toast.success(
        status === "entered" ? "سُجّل أنه أُدخل" : "عُلّم بأنه يحتاج تصحيحاً",
      );
      goNext();
    } catch (e) {
      toast.error("تعذّر الحفظ", {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };

  // Keys: Ctrl/Cmd+Shift+digit copies; Enter = entered → next, but only when
  // focus is not in a field or on a button (so typing never saves by accident).
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  const onKey = (e: KeyboardEvent) => {
    if (paused) return;
    const i = copyShortcutIndex(e);
    if (i !== null) {
      e.preventDefault();
      void copyField(i);
      return;
    }
    if (
      e.key === "Enter" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !e.altKey &&
      !fixing &&
      enterMeansNext(e.target)
    ) {
      e.preventDefault();
      if (missing.length === 0) void save("entered");
      else
        toast.error("بعض الحقول ناقصة", {
          description: "أكمل البيانات أو علّمه «يحتاج تصحيح».",
        });
    }
  };
  useEffect(() => {
    keys.current = onKey;
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const s = ctx.student;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => onSelect(null)}>
          <ArrowRightIcon />
          العودة إلى القائمة
        </Button>
        <div className="flex items-center gap-2">
          {index >= 0 && (
            <span className="tabular text-small text-muted-foreground">
              {index + 1} من {rows.length}
            </span>
          )}
          <Button
            variant="outline"
            size="icon"
            aria-label="الطالب السابق"
            disabled={prevId === null}
            onClick={() => prevId && onSelect(prevId)}
          >
            <ArrowRightIcon />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="الطالب التالي"
            disabled={nextId === null}
            onClick={() => nextId && onSelect(nextId)}
          >
            <ArrowLeftIcon />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
        <PersonAvatar name={s.fullName} photoAttachmentId={data.photoAttachmentId} />
        <div className="grid min-w-0 flex-1">
          <h2 className="truncate text-title font-semibold">{s.fullName}</h2>
          <p className="text-small text-muted-foreground">
            <span className="tabular">{s.studentNumber}</span>
            {s.gradeName && s.sectionName
              ? ` · ${s.gradeName} - ${s.sectionName}`
              : ""}
          </p>
        </div>
        <StatusBadge
          kind="registration"
          status={data.registration?.status ?? "pending"}
        />
      </div>

      {lockedMessage && (
        <Notice tone="danger" title={lockedMessage}>
          <p>
            يمكنك الاطلاع على البيانات، لكن التسجيل معطّل حتى ينتهي زميلك أو
            تنتهي مهلة الحجز.
          </p>
        </Notice>
      )}
      {!canEdit && (
        <Notice tone="info" title="عرض فقط">
          <p>لا تملك صلاحية تعديل بيانات الهوية أو تسجيل الإدخال.</p>
        </Notice>
      )}
      {missing.length > 0 && (
        <Notice
          tone="warning"
          title={`ينقص ${missing.length} من الحقول الإلزامية`}
          actions={
            canEdit ? (
              <Button size="sm" onClick={() => onComplete(studentId)}>
                <PencilIcon />
                إكمال الآن
              </Button>
            ) : undefined
          }
        >
          <p>{missing.map((m) => m.field.label).join("، ")}</p>
        </Notice>
      )}

      <ol className="grid gap-2" aria-label={`حقول ${data.platform.name}`}>
        {fields.map(({ field, value }, i) => {
          const hint = shortcutLabel(i, mac);
          return (
            <li
              key={field.id}
              className={cn(
                "grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg border bg-card p-3",
                value === null &&
                  (field.required
                    ? "border-destructive/40 bg-destructive-subtle"
                    : "bg-muted/40"),
              )}
            >
              <span className="tabular grid size-7 place-items-center rounded-full bg-muted text-caption">
                {i + 1}
              </span>
              <div className="grid min-w-0">
                <span className="text-caption text-muted-foreground">
                  {field.label}
                  <span className="ms-2 opacity-70">
                    ({platformSources[field.source].label})
                  </span>
                </span>
                {value === null ? (
                  field.required ? (
                    <span className="flex items-center gap-1 font-medium text-destructive">
                      <AlertTriangleIcon aria-hidden className="size-4" />
                      ناقص
                    </span>
                  ) : (
                    <span className="text-small text-muted-foreground">
                      غير مطلوب في هذه المنصة
                    </span>
                  )
                ) : (
                  <span
                    dir="auto"
                    className="tabular break-words text-body font-medium"
                  >
                    {value}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {hint && (
                  <kbd
                    dir="ltr"
                    className="hidden rounded border bg-muted px-1.5 py-0.5 text-caption text-muted-foreground lg:inline"
                  >
                    {hint}
                  </kbd>
                )}
                {value === null && canEdit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onComplete(studentId)}
                  >
                    <PencilIcon />
                    إكمال
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={value === null}
                    aria-label={`نسخ ${field.label}`}
                    onClick={() => void copyField(i)}
                  >
                    <CopyIcon />
                    نسخ
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="grid gap-4 rounded-xl border bg-card p-4">
        <div className="grid gap-1.5 sm:max-w-sm">
          <Label htmlFor="platform-reference">
            الرقم المرجعي من المنصة (اختياري)
          </Label>
          <Input
            id="platform-reference"
            dir="ltr"
            autoComplete="off"
            value={reference}
            disabled={blocked}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>

        {fixing && (
          <div className="grid gap-1.5">
            <Label htmlFor="platform-note">ما الذي يحتاج تصحيحاً؟</Label>
            <Textarea
              id="platform-note"
              value={note}
              disabled={blocked}
              aria-invalid={noteError !== null}
              aria-describedby={noteError ? "platform-note-error" : undefined}
              onChange={(e) => {
                setNote(e.target.value);
                setNoteError(null);
              }}
            />
            {noteError && (
              <p id="platform-note-error" className="text-small text-destructive">
                {noteError}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={blocked || mark.isPending}
            onClick={() => void save("entered")}
          >
            <CheckIcon />
            تم إدخاله ← التالي
            <kbd
              dir="ltr"
              className="ms-1 hidden rounded border border-primary-foreground/40 px-1 text-caption lg:inline"
            >
              Enter
            </kbd>
          </Button>
          {fixing ? (
            <Button
              variant="secondary"
              disabled={blocked || mark.isPending}
              onClick={() => void save("needs_fix")}
            >
              حفظ «يحتاج تصحيح» ← التالي
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={blocked}
              onClick={() => setFixing(true)}
            >
              <AlertTriangleIcon />
              يحتاج تصحيح
            </Button>
          )}
          <Button variant="ghost" onClick={goNext}>
            <SkipForwardIcon />
            تخطّي
          </Button>
        </div>
        {row?.note && !fixing && (
          <p className="text-small text-muted-foreground">
            ملاحظة سابقة: {row.note}
          </p>
        )}
      </div>
    </div>
  );
}
