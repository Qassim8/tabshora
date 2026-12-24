import { useState } from "react";
import {
  KeyRoundIcon,
  LockOpenIcon,
  PencilIcon,
  UserCheckIcon,
  UserXIcon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { usePermission } from "@/auth/usePermission";
import {
  useResetUserPassword,
  useSetUserActive,
  useUnlockUser,
  useUsers,
} from "@/hooks/queries";
import { relativeTimeAr } from "@/shared/dates";
import type { Id, UserListItem } from "@/shared/schemas";
import {
  TemporaryPasswordDialog,
  type RevealedPassword,
} from "../components/TemporaryPasswordDialog";
import { UserSheet } from "../forms/UserSheet";
import { userFactsOf } from "../lib/facts";
import { roleChangeBlocker } from "@/shared/userRules";

type Editing = { user: UserListItem | null } | null;
/** The user a question is about, and the key made when it was asked. */
type Asking = { user: UserListItem; key: Id } | null;
const ask = (user: UserListItem): Asking => ({ user, key: crypto.randomUUID() });

function UserCard({
  u,
  onEdit,
  onToggle,
  onResetPassword,
  onUnlock,
  canUpdate,
}: {
  u: UserListItem;
  onEdit: () => void;
  onToggle: () => void;
  onResetPassword: () => void;
  onUnlock: () => void;
  canUpdate: boolean;
}) {
  const active = u.user.isActive;
  return (
    <li className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-2 font-semibold">
            {u.user.fullName}
            {u.isSelf && <Badge variant="secondary">أنت</Badge>}
            {!active && <Badge variant="outline">معطّل</Badge>}
            {u.lockedUntil && <Badge variant="outline">مقفل مؤقتاً</Badge>}
          </span>
          <bdi dir="ltr" className="truncate text-start text-small text-muted-foreground">
            {u.user.email}
          </bdi>
          {u.user.phone && <PhoneText value={u.user.phone} className="text-small text-muted-foreground" />}
        </div>
        {canUpdate && (
          <div className="flex flex-wrap gap-2">
            {u.lockedUntil && (
              <Button variant="outline" size="md" onClick={onUnlock}>
                <LockOpenIcon aria-hidden />
                فك القفل
              </Button>
            )}
            <Button variant="outline" size="md" onClick={onEdit}>
              <PencilIcon aria-hidden />
              تعديل
            </Button>
            {active && !u.isSelf && (
              <Button variant="outline" size="md" onClick={onResetPassword}>
                <KeyRoundIcon aria-hidden />
                كلمة مرور جديدة
              </Button>
            )}
            <DisabledReason reason={active ? u.disableBlocker : null}>
              <Button
                variant="outline"
                size="md"
                disabled={active && u.disableBlocker !== null}
                onClick={onToggle}
              >
                {active ? (
                  <UserXIcon aria-hidden />
                ) : (
                  <UserCheckIcon aria-hidden />
                )}
                {active ? "تعطيل" : "تفعيل"}
              </Button>
            </DisabledReason>
          </div>
        )}
      </div>
      <p className="text-small text-muted-foreground">
        {u.roleNames.length > 0 ? u.roleNames.join("، ") : "بلا دور"}
        {" · "}
        {u.roleKey === "owner" || u.allBranches
          ? "كل الفروع"
          : u.branchNames.length > 0
            ? u.branchNames.join("، ")
            : "حسب الدور"}
        {" · "}
        {u.lastLoginAt ? `آخر دخول ${relativeTimeAr(u.lastLoginAt)}` : "لم يدخل بعد"}
      </p>
      {u.failedLogins > 0 && (
        <p className="text-small text-muted-foreground">
          محاولات دخول فاشلة في آخر 24 ساعة:{" "}
          <span className="tabular">{u.failedLogins}</span>
        </p>
      )}
    </li>
  );
}

export default function UsersPage() {
  const users = useUsers();
  const canCreate = usePermission("create", "users");
  const canUpdate = usePermission("update", "users");
  const setActive = useSetUserActive();
  const [editing, setEditing] = useState<Editing>(null);
  const unlock = useUnlockUser();
  const [disabling, setDisabling] = useState<Asking>(null);
  const [resetting, setResetting] = useState<Asking>(null);
  const [revealed, setRevealed] = useState<RevealedPassword | null>(null);
  const resetPassword = useResetUserPassword();

  const unlockNow = (u: UserListItem) =>
    void unlock
      .mutateAsync({ id: u.user.id, key: crypto.randomUUID() })
      .then(() => toast.success(`يستطيع ${u.user.fullName} الدخول الآن`))
      .catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : "تعذّر فك القفل"),
      );

  return (
    <PageContainer>
      <PageHeader
        title="المستخدمون"
        description="من يدخل النظام، وما دوره، وأي الفروع يراها. التعطيل يمنع الدخول ويبقي سجل ما فعله."
        createAction={
          canCreate
            ? {
                label: "مستخدم جديد",
                onClick: () => setEditing({ user: null }),
                schoolWide: true,
              }
            : undefined
        }
      />
      <QueryState
        query={users}
        isEmpty={(v) => v.items.length === 0}
        empty={
          <EmptyState
            icon={<UsersIcon />}
            title="لا يوجد مستخدمون"
            description="أضف أول مستخدم وحدّد دوره."
          />
        }
      >
        {(view) => {
          const active = view.items.filter((u) => u.user.isActive);
          const off = view.items.filter((u) => !u.user.isActive);
          const facts = userFactsOf(view.items);
          const me = view.items.find((u) => u.isSelf);
          const lockedFor = (u: UserListItem) =>
            roleChangeBlocker(
              facts.find((f) => f.id === u.user.id) ?? {
                id: u.user.id,
                isActive: u.user.isActive,
                isOwner: false,
              },
              "accountant",
              me?.user.id ?? "",
              facts,
            );
          return (
            <>
              <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {active.map((u) => (
                  <UserCard
                    key={u.user.id}
                    u={u}
                    canUpdate={canUpdate}
                    onEdit={() => setEditing({ user: u })}
                    onToggle={() => setDisabling(ask(u))}
                    onResetPassword={() => setResetting(ask(u))}
                    onUnlock={() => unlockNow(u)}
                  />
                ))}
              </ul>
              {off.length > 0 && (
                <CollapsibleSection
                  title="الحسابات المعطّلة"
                  badge={<span className="tabular">{off.length}</span>}
                  description="لا تدخل النظام. يمكن تفعيلها من هنا."
                >
                  <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {off.map((u) => (
                      <UserCard
                        key={u.user.id}
                        u={u}
                        canUpdate={canUpdate}
                        onEdit={() => setEditing({ user: u })}
                        onResetPassword={() => setResetting(ask(u))}
                        onUnlock={() => unlockNow(u)}
                        onToggle={() =>
                          void setActive
                            .mutateAsync({ id: u.user.id, active: true, key: crypto.randomUUID() })
                            .then(() => toast.success(`تم تفعيل ${u.user.fullName}`))
                            .catch((e: unknown) =>
                              toast.error(e instanceof Error ? e.message : "تعذّر التفعيل"),
                            )
                        }
                      />
                    ))}
                  </ul>
                </CollapsibleSection>
              )}
              {editing && (
                <UserSheet
                  key={editing.user?.user.id ?? "new"}
                  user={editing.user}
                  roles={view.roles}
                  roleLockedReason={editing.user ? lockedFor(editing.user) : null}
                  open
                  onOpenChange={(open) => !open && setEditing(null)}
                  onCreated={(c) =>
                    setRevealed({
                      name: c.user.fullName,
                      email: c.user.email,
                      password: c.temporaryPassword,
                      kind: "created",
                    })
                  }
                />
              )}
            </>
          );
        }}
      </QueryState>
      <TemporaryPasswordDialog
        value={revealed}
        onClose={() => setRevealed(null)}
      />
      <ConfirmDialog
        open={resetting !== null}
        onOpenChange={(open) => !open && setResetting(null)}
        title={`كلمة مرور جديدة لـ${resetting?.user.user.fullName ?? ""}؟`}
        description="تُنشأ كلمة مؤقتة جديدة وتظهر لك مرة واحدة، وتنتهي جلساته الحالية، ويختار كلمة مرور بنفسه عند دخوله."
        confirmLabel="إنشاء كلمة مرور جديدة"
        onConfirm={async () => {
          if (!resetting) return;
          try {
            const r = await resetPassword.mutateAsync({
              id: resetting.user.user.id,
              key: resetting.key,
            });
            setRevealed({
              name: resetting.user.user.fullName,
              email: resetting.user.user.email,
              password: r.temporaryPassword,
              kind: "reset",
            });
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر الإنشاء");
            throw e;
          }
        }}
      />
      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(open) => !open && setDisabling(null)}
        title={`تعطيل ${disabling?.user.user.fullName ?? ""}؟`}
        description="يخرج من النظام فوراً ولن يستطيع الدخول حتى تفعّله من جديد. يبقى كل ما سجّله محفوظاً في سجل العمليات."
        confirmLabel="تعطيل الحساب"
        tone="destructive"
        onConfirm={async () => {
          if (!disabling) return;
          try {
            await setActive.mutateAsync({
              id: disabling.user.user.id,
              active: false,
              key: disabling.key,
            });
            toast.success(`تم تعطيل ${disabling.user.user.fullName}`);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر التعطيل");
            throw e;
          }
        }}
      />
    </PageContainer>
  );
}
