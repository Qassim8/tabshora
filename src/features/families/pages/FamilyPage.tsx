import { useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MoneyText } from "@/components/ui/money-text";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { WriteButton } from "@/components/ui/write-button";
import { useCancelCharge, useFamily } from "@/hooks/queries";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { money } from "@/shared/money";
import type { ChargeView, FamilyChild, FamilyDetail } from "@/shared/schemas";
import { AddDiscountSheet } from "../components/AddDiscountSheet";
import { ChargesTable } from "../components/ChargesTable";
import { DiscountAlerts } from "../components/DiscountAlerts";
import { FamilyFigures } from "../components/FamilyFigures";
import { FamilyLog } from "../components/FamilyLog";
import { OpeningBalanceSheet } from "../components/OpeningBalanceSheet";
import { ScheduleSection } from "../components/ScheduleSection";

/**
 * One family account (DEC-024): what it owes, its schedule, the children's
 * shares and every movement. Payments are recorded from collection, not here.
 */
export default function FamilyPage() {
  const { familyId = null } = useParams();
  const family = useFamily(familyId);
  return (
    <PageContainer>
      <PageHeader
        title="حساب الأسرة"
        breadcrumb={[
          { label: "حسابات الأسر", to: "/families" },
          { label: family.data?.guardian.fullName ?? "حساب الأسرة" },
        ]}
      />
      <QueryState
        query={family}
        notFound={{ title: "حساب الأسرة غير موجود", backTo: "/families" }}
      >
        {(data) => <FamilyView family={data} />}
      </QueryState>
    </PageContainer>
  );
}

function FamilyView({ family }: { family: FamilyDetail }) {
  const { multi, isVisible } = useCurrencyVisibility();
  const summaries = family.summaries.filter((s) => isVisible(s.currency));
  const schedules = family.schedules.filter((s) => isVisible(s.currency));
  const showCurrency = multi && summaries.length > 1;
  const [discountFor, setDiscountFor] = useState<string | null | false>(false);
  const [cancelling, setCancelling] = useState<ChargeView | null>(null);
  const [openingOpen, setOpeningOpen] = useState(false);
  const cancel = useCancelCharge();
  const { can } = family;

  return (
    <div className="grid min-w-0 gap-6">
      <section
        aria-label="ولي الأمر الدافع"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="grid gap-1">
          <h2 className="text-xl font-semibold">{family.guardian.fullName}</h2>
          <span className="flex flex-wrap items-center gap-3 text-small text-muted-foreground">
            <PhoneText value={family.guardian.phone} />
            <span>
              الأبناء: <span className="tabular">{family.children.length}</span>
            </span>
            <StatusBadge kind="standing" status={family.standing} />
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {can.grantDiscount && (
            <WriteButton variant="outline" onClick={() => setDiscountFor(null)}>
              إضافة خصم
            </WriteButton>
          )}
          {can.openingBalance && (
            <WriteButton
              variant="outline"
              needsBranch
              onClick={() => setOpeningOpen(true)}
            >
              رصيد افتتاحي
            </WriteButton>
          )}
        </div>
      </section>

      <FamilyFigures summaries={summaries} showCurrency={showCurrency} />

      <DiscountAlerts
        alerts={family.discountAlerts}
        familyAccountId={family.account.id}
        academicYearId={family.academicYearId}
        orderBy={family.siblingOrderBy}
        canGrant={can.grantDiscount}
      />

      {schedules.map((s) => (
        <ScheduleSection
          key={s.currency}
          familyAccountId={family.account.id}
          academicYearId={family.academicYearId}
          data={s}
          canEdit={can.editSchedule}
          showCurrency={showCurrency}
        />
      ))}

      <PageSection
        title="الأبناء"
        description="حصة كل ابن من المدفوع للعلم فقط: توزيع داخلي تلقائي لدفعات الأسرة على البنود (الرصيد الافتتاحي أولاً ثم الأقدم)."
      >
        <div className="grid gap-5">
          {family.children.length === 0 && (
            <p className="text-muted-foreground">لا أبناء ظاهرون لك.</p>
          )}
          {family.children.map((c) => (
            <ChildBlock
              key={c.id}
              child={c}
              isVisible={isVisible}
              onDiscount={
                can.grantDiscount
                  ? (v) => setDiscountFor(v.charge.id)
                  : undefined
              }
              onCancel={can.cancelCharge ? setCancelling : undefined}
            />
          ))}
          {family.openingBalances.length > 0 && (
            <div className="grid gap-2">
              <h3 className="font-medium">الرصيد الافتتاحي</h3>
              <ChargesTable
                caption="الرصيد الافتتاحي"
                charges={family.openingBalances}
                onDiscount={
                  can.grantDiscount
                    ? (v) => setDiscountFor(v.charge.id)
                    : undefined
                }
                onCancel={can.cancelCharge ? setCancelling : undefined}
              />
            </div>
          )}
        </div>
      </PageSection>

      <PageSection
        title="سجل الحركات"
        description="الرسوم والخصومات والدفعات وإلغاؤها. لا يُحذف شيء."
      >
        <FamilyLog entries={family.log} />
      </PageSection>

      {discountFor !== false && (
        <AddDiscountSheet
          family={family}
          chargeId={discountFor}
          onOpenChange={(o) => !o && setDiscountFor(false)}
        />
      )}
      {openingOpen && (
        <OpeningBalanceSheet
          familyAccountId={family.account.id}
          onOpenChange={setOpeningOpen}
        />
      )}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={`إلغاء «${cancelling?.charge.description ?? ""}»؟`}
        description={
          cancelling && cancelling.paidMinor > 0 ? (
            <>
              ما خُصّص له من دفعات الأسرة (
              <MoneyText
                value={money(cancelling.paidMinor, cancelling.charge.currency)}
              />
              ) ينتقل تلقائياً إلى بنود الإخوة. البند يبقى في السجل بحالة «ملغى».
            </>
          ) : (
            "البند يبقى في السجل بحالة «ملغى»."
          )
        }
        confirmLabel="إلغاء البند"
        tone="destructive"
        requireReason
        reasonLabel="سبب الإلغاء"
        onConfirm={async (reason) => {
          if (!cancelling || !reason) return;
          try {
            await cancel.mutateAsync({
              id: cancelling.charge.id,
              input: { reason },
            });
          } catch (e) {
            toast.error("تعذّر إلغاء البند", {
              description: e instanceof Error ? e.message : undefined,
            });
            throw e;
          }
          toast.success("أُلغي البند");
        }}
      />
    </div>
  );
}

function ChildBlock({
  child,
  isVisible,
  onDiscount,
  onCancel,
}: {
  child: FamilyChild;
  isVisible: (currency: string) => boolean;
  onDiscount?: (v: ChargeView) => void;
  onCancel?: (v: ChargeView) => void;
}) {
  const place = [
    child.branchName,
    child.gradeName && child.sectionName
      ? `${child.gradeName} - ${child.sectionName}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const charges = child.charges.filter((v) => isVisible(v.charge.currency));
  return (
    <article className="grid gap-3" aria-label={child.fullName}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="grid">
          <Link
            to={`/students/${child.id}?tab=finance`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {child.fullName}
          </Link>
          <span className="text-caption text-muted-foreground">
            <span className="tabular">{child.studentNumber}</span>
            {place && ` · ${place}`}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
          {child.enrollmentStatus && child.enrollmentStatus !== "active" && (
            <StatusBadge kind="enrollment" status={child.enrollmentStatus} />
          )}
          {child.shares
            .filter((s) => isVisible(s.currency))
            .map((s) => (
              <span key={s.currency} className="text-muted-foreground">
                الصافي <MoneyText value={money(s.netMinor, s.currency)} /> ·
                المتبقي{" "}
                <MoneyText
                  value={money(s.remainingMinor, s.currency)}
                  className="font-medium text-foreground"
                />
              </span>
            ))}
        </span>
      </header>
      {charges.length === 0 ? (
        <p className="text-small text-muted-foreground">
          لا رسوم على هذا الابن في العام المحدد.
        </p>
      ) : (
        <ChargesTable
          caption={`رسوم ${child.fullName}`}
          charges={charges}
          onDiscount={onDiscount}
          onCancel={onCancel}
        />
      )}
    </article>
  );
}
