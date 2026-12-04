import { MoneyText } from "@/components/ui/money-text";
import { radii, sampleAmounts, swatchGroups, typeScale } from "../fixtures";
import { ShowcaseSection } from "../Specimen";

/** Colors, type scale, radii and digits: the visual identity reference. */
export function Foundations() {
  return (
    <ShowcaseSection
      id="foundations"
      title="الهوية البصرية"
      description="المرجع الذي تُراجَع عليه الألوان والخط والمقاسات. كل قيمة هنا متغير في index.css، والمكونات لا تستخدم ألواناً خارجها."
    >
      <div className="grid gap-6">
        {swatchGroups.map((group) => (
          <div key={group.title} className="grid gap-3">
            <h3 className="text-title font-semibold">{group.title}</h3>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {group.swatches.map((s) => (
                <li
                  key={s.token}
                  className="grid overflow-hidden rounded-xl border bg-card"
                >
                  <div
                    className="grid h-16 place-items-center border-b text-lead font-semibold"
                    style={{
                      background: `var(--${s.token})`,
                      color: s.on ? `var(--${s.on})` : undefined,
                    }}
                  >
                    {s.on ? "نص" : null}
                  </div>
                  <div className="grid gap-0.5 p-3">
                    <span className="text-small font-medium">{s.role}</span>
                    <code
                      dir="ltr"
                      className="text-start text-caption text-muted-foreground"
                    >
                      --{s.token}
                    </code>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="grid gap-3">
        <h3 className="text-title font-semibold">سلّم الخط</h3>
        <p className="text-small text-muted-foreground">
          IBM Plex Sans Arabic بأوزان 400 و500 و600 و700. الأرقام لاتينية،
          وجدولية (tabular) في الجداول والمبالغ.
        </p>
        <dl className="grid divide-y rounded-xl border bg-card">
          {typeScale.map((t) => (
            <div
              key={t.name}
              className="grid items-baseline gap-2 px-5 py-4 sm:grid-cols-[8rem_1fr]"
            >
              <dt className="grid text-caption text-muted-foreground">
                <code dir="ltr" className="text-start">
                  {t.className}
                </code>
                <span className="tabular">{t.px}px</span>
              </dt>
              <dd className="grid gap-1">
                <span className={t.className}>سجّل دفعة جديدة للطالب</span>
                <span className="text-caption text-muted-foreground">
                  {t.use}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="grid content-start gap-3">
          <h3 className="text-title font-semibold">الأوزان</h3>
          <div className="grid gap-1 rounded-xl border bg-card p-5 text-lead">
            <span className="font-normal">400 عادي: نص الجداول</span>
            <span className="font-medium">500 متوسط: العناوين الصغيرة</span>
            <span className="font-semibold">600 شبه عريض: العناوين</span>
            <span className="font-bold">700 عريض: للاستثناء فقط</span>
          </div>
        </div>
        <div className="grid content-start gap-3">
          <h3 className="text-title font-semibold">الزوايا والظل</h3>
          <div className="flex flex-wrap gap-3 rounded-xl border bg-card p-5">
            {radii.map((r) => (
              <div key={r.name} className="grid justify-items-center gap-1">
                <div
                  className={`size-14 border-2 border-primary/40 bg-primary-subtle ${r.className}`}
                />
                <code dir="ltr" className="text-caption">
                  {r.name}
                </code>
                <span className="text-caption text-muted-foreground">
                  {r.use}
                </span>
              </div>
            ))}
            <div className="grid justify-items-center gap-1">
              <div className="size-14 rounded-2xl bg-card shadow-overlay" />
              <code dir="ltr" className="text-caption">
                shadow-overlay
              </code>
              <span className="text-caption text-muted-foreground">
                النوافذ فقط
              </span>
            </div>
          </div>
        </div>
        <div className="grid content-start gap-3">
          <h3 className="text-title font-semibold">الأرقام</h3>
          <div className="grid justify-items-start gap-2 rounded-xl border bg-card p-5 text-lead">
            {sampleAmounts.map((a) => (
              <MoneyText key={a.label} value={a.value} />
            ))}
            <span className="text-caption text-muted-foreground">
              الأرقام الجدولية تجعل المبالغ تصطف عمودياً.
            </span>
          </div>
        </div>
      </div>
    </ShowcaseSection>
  );
}
