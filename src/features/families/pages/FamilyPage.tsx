import { useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import {
  EyeIcon,
  MessageCircleIcon,
  PencilIcon,
  PrinterIcon,
  SendIcon,
  UserPlusIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { KeyValueList } from "@/components/ui/key-value-list";
import { MoneyText } from "@/components/ui/money-text";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { PayerNumber } from "@/components/ui/payer-number";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { WriteButton } from "@/components/ui/write-button";
import { usePermission } from "@/auth/usePermission";
import { EditGuardianSheet } from "@/features/students/forms/EditGuardianSheet";
import {
  useCancelCharge,
  useCancelDiscount,
  useFamily,
  useSaveSchedule,
  useSchoolSettings,
} from "@/hooks/queries";
import { ReceivePaymentButton } from "@/features/payments/components/ReceivePaymentButton";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { formatDateAr } from "@/shared/dates";
import {
  adjustmentKindLabels,
  guardianRelationLabels,
  paymentMethodLabels,
  preferredContactLabels,
} from "@/shared/labels";
import { money } from "@/shared/money";
import type {
  ChargeAdjustment,
  ChargeView,
  FamilyChild,
  FamilyDetail,
} from "@/shared/schemas";
import { AddDiscountSheet } from "../components/AddDiscountSheet";
import { ChargesTable } from "../components/ChargesTable";
import { DiscountAlerts } from "../components/DiscountAlerts";
import { reminderUrl } from "../lib/reminder";
import { FamilyFigures } from "../components/FamilyFigures";
import { FamilyLog } from "../components/FamilyLog";
import { OpeningBalanceSheet } from "../components/OpeningBalanceSheet";
import { PaymentDates } from "../components/PaymentDates";

/**
 * A payer and their children (DEC-024/028), on one page without tabs: who
 * they are, what is left and late, the children, the payment dates, past
 * payments, and the rarely needed rest folded under «تفاصيل أكثر».
 */
export default function FamilyPage() {
  const { familyId = null } = useParams();
  const family = useFamily(familyId);
  const name = family.data?.guardian.fullName;
  return (
    <PageContainer>
      <PageHeader
        title={name ?? "ولي الأمر وأبناؤه"}
        breadcrumb={[
          { label: "تحصيل الرسوم", to: "/families" },
          { label: name ?? "ولي الأمر وأبناؤه" },
        ]}
      />
      <QueryState
        query={family}
        notFound={{
          title: "لم نجد ولي الأمر هذا",
          backTo: "/families",
        }}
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
  const [editingGuardian, setEditingGuardian] = useState(false);
  const [cancelKey, setCancelKey] = useState("");
  const startCancel = (v: ChargeView) => {
    setCancelKey(crypto.randomUUID());
    setCancelling(v);
  };
  const cancel = useCancelCharge();
  const [undoing, setUndoing] = useState<{
    view: ChargeView;
    discount: ChargeAdjustment;
  } | null>(null);
  const cancelDiscount = useCancelDiscount();
  const saveSchedule = useSaveSchedule();
  const canAddChild = usePermission("create", "students");
  const { can, guardian } = family;
  const payer = guardian.fullName;
  const school = useSchoolSettings().data;
  const wa = reminderUrl(guardian.phone, payer, family.summaries, school);
  const onDiscount = can.grantDiscount
    ? (v: ChargeView) => setDiscountFor(v.charge.id)
    : undefined;
  const onCancel = can.cancelCharge ? startCancel : undefined;
  const onCancelDiscount = can.grantDiscount
    ? (view: ChargeView, discount: ChargeAdjustment) => {
        setCancelKey(crypto.randomUUID());
        setUndoing({ view, discount });
      }
    : undefined;

  return (
    <div className="grid min-w-0 gap-6">
      {/* Who: phone and WhatsApp. */}
      <section
        aria-label="ولي الأمر"
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <PhoneText value={guardian.phone} className="text-lg" />
        <PayerNumber value={family.account.payerNumber} className="text-lg" />
        {wa && (
          <Button asChild variant="outline" className="h-11 sm:h-9">
            <a href={wa} target="_blank" rel="noopener noreferrer">
              <MessageCircleIcon />
              واتساب
            </a>
          </Button>
        )}
        {family.standing !== "paid" && (
          <StatusBadge kind="standing" status={family.standing} />
        )}
      </section>

      <FamilyFigures
        summaries={summaries}
        showCurrency={showCurrency}
        payerName={payer}
      />

      {can.receivePayment && (
        <ReceivePaymentButton
          familyAccountId={family.account.id}
          size="lg"
          className="h-14 w-full text-lead max-md:h-14 sm:w-auto sm:justify-self-start sm:px-8"
        />
      )}

      <PageSection
        title={`أبناء ${payer}`}
        actions={
          canAddChild ? (
            <Button asChild variant="outline" className="h-11 sm:h-9">
              <Link to={`/students?register=1&payer=${guardian.id}`}>
                <UserPlusIcon />
                إضافة ابن
              </Link>
            </Button>
          ) : undefined
        }
      >
        {family.children.length === 0 ? (
          <p className="text-muted-foreground">
            لا أبناء ظاهرون لك في هذا العام.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {family.children.map((c) => (
              <ChildCard key={c.id} child={c} isVisible={isVisible} />
            ))}
          </ul>
        )}
      </PageSection>

      {schedules.length === 0 ? (
        <PageSection title="مواعيد الدفع">
          <p className="text-muted-foreground">
            لا رسوم على الأبناء بعد، فلا مواعيد دفع.
          </p>
        </PageSection>
      ) : (
        schedules.map((s) => (
          <PageSection
            key={s.currency}
            title={
              showCurrency ? `مواعيد الدفع (${s.currency})` : "مواعيد الدفع"
            }
          >
            <PaymentDates
              currency={s.currency}
              lines={s.schedule?.lines ?? []}
              netMinor={s.netMinor}
              paidMinor={s.paidMinor}
              today={family.asOf}
              canEdit={can.editSchedule}
              payerName={payer}
              onChange={async (lines, key) => {
                await saveSchedule.mutateAsync({
                  key,
                  input: {
                    familyAccountId: family.account.id,
                    academicYearId: family.academicYearId,
                    currency: s.currency,
                    lines,
                  },
                });
                toast.success("حُفظت مواعيد الدفع");
              }}
            />
          </PageSection>
        ))
      )}

      <PageSection
        title="الرسوم والخصومات"
        actions={
          can.grantDiscount ? (
            <WriteButton variant="outline" onClick={() => setDiscountFor(null)}>
              إضافة خصم
            </WriteButton>
          ) : undefined
        }
      >
        {!can.grantDiscount && (
          <p
            className="text-small text-muted-foreground"
            data-testid="discount-not-granted"
          >
            الخصم يمنحه المالك أو المحاسب
          </p>
        )}
        <DiscountAlerts
          alerts={family.discountAlerts}
          familyAccountId={family.account.id}
          academicYearId={family.academicYearId}
          orderBy={family.siblingOrderBy}
          canGrant={can.grantDiscount}
        />
        {family.children.map((c) => {
          const charges = c.charges.filter((v) => isVisible(v.charge.currency));
          return charges.length === 0 ? null : (
            <div key={c.id} className="grid gap-2">
              <h3 className="text-small font-medium">{c.fullName}</h3>
              <ChargesTable
                caption={`رسوم ${c.fullName}`}
                charges={charges}
                onDiscount={onDiscount}
                onCancel={onCancel}
                onCancelDiscount={onCancelDiscount}
              />
            </div>
          );
        })}
        <p className="text-caption text-muted-foreground">
          حصة كل ابن من المدفوع للعلم فقط: تُحسب تلقائياً (الرصيد الافتتاحي أولاً
          ثم الأقدم).
        </p>
      </PageSection>

      <PageSection title="الدفعات السابقة">
        <PastPayments payments={family.payments} isVisible={isVisible} />
      </PageSection>

      <CollapsibleSection
        title="تفاصيل أكثر"
        description="أولياء الأمور الآخرون، بيانات ولي الأمر، الرصيد الافتتاحي، سجل العمليات"
      >
        <div className="grid gap-8">
          <section aria-labelledby="family-others" className="grid gap-3">
            <h3 id="family-others" className="font-semibold">
              أولياء الأمور الآخرون
            </h3>
            {family.otherGuardians.length === 0 ? (
              <p className="text-small text-muted-foreground">لا أحد.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {family.otherGuardians.map((g) => (
                  <li
                    key={g.guardianId}
                    className="grid gap-1 rounded-xl border p-3"
                  >
                    <span className="font-medium">
                      {g.fullName}
                      <span className="ms-2 text-small font-normal text-muted-foreground">
                        {guardianRelationLabels[g.relation]}
                      </span>
                    </span>
                    <PhoneText
                      value={g.phone}
                      className="text-small text-muted-foreground"
                    />
                    <span className="text-caption text-muted-foreground">
                      لـ{g.childNames.map((n) => n.split(" ")[0]).join("، ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="family-guardian" className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="family-guardian" className="font-semibold">
                بيانات {payer}
              </h3>
              {family.canEditGuardian && (
                <WriteButton
                  variant="outline"
                  onClick={() => setEditingGuardian(true)}
                >
                  <PencilIcon />
                  تعديل البيانات
                </WriteButton>
              )}
            </div>
            <KeyValueList
              items={[
                {
                  label: "الهاتف",
                  value: <PhoneText value={guardian.phone} />,
                },
                {
                  label: "رقم بديل",
                  value: guardian.altPhone ? (
                    <PhoneText value={guardian.altPhone} />
                  ) : null,
                },
                {
                  label: "البريد الإلكتروني",
                  value: guardian.email && (
                    <bdi dir="ltr">{guardian.email}</bdi>
                  ),
                },
                {
                  label: "وسيلة التواصل المفضلة",
                  value: preferredContactLabels[guardian.preferredContact],
                },
                { label: "العنوان", value: guardian.address, wide: true },
              ]}
            />
          </section>

          {(can.openingBalance || family.openingBalances.length > 0) && (
            <section aria-labelledby="family-opening" className="grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="family-opening" className="font-semibold">
                  الرصيد الافتتاحي
                </h3>
                {can.openingBalance && (
                  <WriteButton
                    variant="outline"
                    needsBranch
                    onClick={() => setOpeningOpen(true)}
                  >
                    إضافة رصيد افتتاحي
                  </WriteButton>
                )}
              </div>
              {family.openingBalances.length === 0 ? (
                <p className="text-small text-muted-foreground">
                  لا رصيد افتتاحي.
                </p>
              ) : (
                <ChargesTable
                  caption="الرصيد الافتتاحي"
                  charges={family.openingBalances}
                  onDiscount={onDiscount}
                  onCancel={onCancel}
                  onCancelDiscount={onCancelDiscount}
                />
              )}
            </section>
          )}

          <section aria-labelledby="family-log" className="grid gap-3">
            <h3 id="family-log" className="font-semibold">
              سجل العمليات
            </h3>
            <p className="text-caption text-muted-foreground">
              الرسوم والخصومات والدفعات وإلغاؤها. لا يُحذف شيء.
            </p>
            <FamilyLog entries={family.log} />
          </section>
        </div>
      </CollapsibleSection>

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
      {family.canEditGuardian && (
        <EditGuardianSheet
          key={guardian.updatedAt}
          guardian={guardian}
          open={editingGuardian}
          onOpenChange={setEditingGuardian}
        />
      )}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={`إلغاء «${cancelling?.charge.description ?? ""}»؟`}
        description={
          cancelling && cancelling.paidMinor > 0 ? (
            <>
              ما دُفع منها (
              <MoneyText
                value={money(cancelling.paidMinor, cancelling.charge.currency)}
              />
              ) يُحسب تلقائياً لرسوم الإخوة. تبقى الرسوم في السجل بحالة «ملغاة».
            </>
          ) : (
            "تبقى الرسوم في السجل بحالة «ملغاة»."
          )
        }
        confirmLabel="إلغاء الرسوم"
        tone="destructive"
        requireReason
        reasonLabel="سبب الإلغاء"
        onConfirm={async (reason) => {
          if (!cancelling || !reason) return;
          try {
            await cancel.mutateAsync({
              id: cancelling.charge.id,
              input: { reason },
              key: cancelKey,
            });
          } catch (e) {
            toast.error("لم تُلغَ الرسوم", {
              description: e instanceof Error ? e.message : undefined,
            });
            throw e;
          }
          toast.success("أُلغيت الرسوم");
        }}
      />
      <ConfirmDialog
        open={undoing !== null}
        onOpenChange={(o) => !o && setUndoing(null)}
        title={
          undoing
            ? `إلغاء ${adjustmentKindLabels[undoing.discount.kind]} على «${undoing.view.charge.description}»؟`
            : ""
        }
        description={
          undoing && (
            <>
              يزيد المطلوب من {payer}{" "}
              <MoneyText
                value={money(
                  -undoing.discount.amountMinor,
                  undoing.view.charge.currency,
                )}
              />
              . يبقى الخصم وإلغاؤه في سجل العمليات، ولا يُقترح من جديد تلقائياً.
            </>
          )
        }
        confirmLabel="إلغاء الخصم"
        tone="destructive"
        requireReason
        reasonLabel="سبب الإلغاء"
        onConfirm={async (reason) => {
          if (!undoing || !reason) return;
          try {
            await cancelDiscount.mutateAsync({
              id: undoing.discount.id,
              input: { reason },
              key: cancelKey,
            });
          } catch (e) {
            toast.error("لم يُلغَ الخصم", {
              description: e instanceof Error ? e.message : undefined,
            });
            throw e;
          }
          toast.success("أُلغي الخصم");
        }}
      />
    </div>
  );
}

function ChildCard({
  child,
  isVisible,
}: {
  child: FamilyChild;
  isVisible: (currency: string) => boolean;
}) {
  const place =
    child.gradeName && child.sectionName
      ? `${child.gradeName} - ${child.sectionName}`
      : child.gradeName;
  const shares = child.shares.filter((s) => isVisible(s.currency));
  return (
    <li>
      <article
        aria-label={child.fullName}
        className="grid h-full gap-2 rounded-xl border bg-card p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <Link
            to={`/students/${child.id}`}
            className="inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-0"
          >
            {child.fullName}
          </Link>
          {child.enrollmentStatus && child.enrollmentStatus !== "active" && (
            <StatusBadge kind="enrollment" status={child.enrollmentStatus} />
          )}
        </div>
        <p className="text-small text-muted-foreground">
          {place ?? "بلا صف هذا العام"}
          {child.branchName && (
            <span className="ms-2">({child.branchName})</span>
          )}
        </p>
        <div className="grid gap-0.5">
          <span className="text-caption text-muted-foreground">
            الرسوم السنوية بعد الخصم
          </span>
          {shares.length === 0 ? (
            <span className="text-small text-muted-foreground">لا رسوم</span>
          ) : (
            shares.map((s) => (
              <MoneyText
                key={s.currency}
                value={money(s.netMinor, s.currency)}
                className="text-lg font-semibold"
              />
            ))
          )}
        </div>
      </article>
    </li>
  );
}

type ReceiptIntent = "view" | "print" | "send";

/**
 * «الدفعات السابقة»: each receipt with its number, date, amount, how it was
 * paid and its state, and «عرض»، «طباعة»، «إرسال» (from the frozen copy).
 */
function PastPayments({
  payments,
  isVisible,
}: {
  payments: FamilyDetail["payments"];
  isVisible: (currency: string) => boolean;
}) {
  const [open, setOpen] = useState<{
    id: string;
    intent: ReceiptIntent;
  } | null>(null);
  const shown = payments.filter(
    (p) => isVisible(p.payment.currency) && p.payment.status !== "draft",
  );
  if (shown.length === 0)
    return <p className="text-muted-foreground">لا دفعات بعد.</p>;
  return (
    <>
      <ul className="grid gap-2" aria-label="الدفعات السابقة">
        {shown.map(({ payment: p, amountMinor, lines, refundedMinor }) => {
          const cancelled = p.status === "cancelled";
          const methods = [...new Set(lines.map((l) => l.method))];
          const methodText =
            methods.length > 1
              ? "مختلط"
              : paymentMethodLabels[methods[0] ?? "cash"];
          return (
            <li
              key={p.id}
              className="grid gap-3 rounded-xl border bg-card px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
            >
              <span className="grid gap-0.5">
                <span className="font-medium">
                  {p.number ? (
                    <>
                      إيصال رقم <bdi className="tabular">{p.number}</bdi>
                    </>
                  ) : (
                    "إيصال بانتظار الاعتماد"
                  )}
                </span>
                <span className="text-small text-muted-foreground">
                  {formatDateAr(p.receivedOn)} · {methodText}
                  {cancelled &&
                    p.cancelReason &&
                    ` · سبب الإلغاء: ${p.cancelReason}`}
                </span>
              </span>
              <span className="flex items-center gap-2 sm:grid sm:justify-items-end sm:gap-1">
                <MoneyText
                  value={money(amountMinor, p.currency)}
                  className={
                    cancelled
                      ? "text-muted-foreground line-through"
                      : "text-base font-semibold"
                  }
                />
                <StatusBadge kind="payment" status={p.status} />
                {refundedMinor > 0 && !cancelled && (
                  <span className="text-caption text-muted-foreground">
                    استُرد <MoneyText value={money(refundedMinor, p.currency)} />
                  </span>
                )}
              </span>
              {p.number && (
                <span className="flex gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`عرض الإيصال ${p.number}`}
                    onClick={() => setOpen({ id: p.id, intent: "view" })}
                  >
                    <EyeIcon />
                    عرض
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`طباعة الإيصال ${p.number}`}
                    onClick={() => setOpen({ id: p.id, intent: "print" })}
                  >
                    <PrinterIcon />
                    طباعة
                  </Button>
                  {!cancelled && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`إرسال الإيصال ${p.number}`}
                      onClick={() => setOpen({ id: p.id, intent: "send" })}
                    >
                      <SendIcon />
                      إرسال
                    </Button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {open && (
        <ReceiptSheet
          paymentId={open.id}
          autoPrint={open.intent === "print"}
          onOpenChange={(o) => !o && setOpen(null)}
        />
      )}
    </>
  );
}
