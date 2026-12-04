import { useState } from "react";
import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Buttons, Inputs } from "./sections/Controls";
import {
  DataDisplay,
  LayoutParts,
  States,
  Tables,
} from "./sections/DataDisplay";
import { DemoForm } from "./sections/DemoForm";
import { Foundations } from "./sections/Foundations";
import { Overlays } from "./sections/Overlays";

const toc = [
  { id: "foundations", label: "الهوية" },
  { id: "buttons", label: "الأزرار" },
  { id: "inputs", label: "الحقول" },
  { id: "form", label: "نموذج كامل" },
  { id: "overlays", label: "الطبقات" },
  { id: "data", label: "عرض البيانات" },
  { id: "states", label: "الحالات" },
  { id: "table", label: "الجدول" },
  { id: "layout", label: "التخطيط" },
];

/** Inside the phone preview frame: no second frame toggle. */
const embedded = new URLSearchParams(window.location.search).has("embed");

/**
 * /dev/ui (development only): every shared component in its states, the
 * visual identity reference, and a phone-width preview of the real app.
 */
export default function UiShowcase() {
  const [view, setView] = useState<"desktop" | "phone">("desktop");

  return (
    <div className="grid gap-8 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="مكتبة المكونات"
        description="صفحة تطوير فقط: كل مكون مشترك بحالاته، ومرجع الألوان والخط. لا تظهر في نسخة الإنتاج."
        actions={
          !embedded && (
            <Tabs
              value={view}
              onValueChange={(v) =>
                setView(v === "phone" ? "phone" : "desktop")
              }
            >
              <TabsList aria-label="عرض المعاينة">
                <TabsTrigger value="desktop">
                  <MonitorIcon />
                  الصفحة
                </TabsTrigger>
                <TabsTrigger value="phone">
                  <SmartphoneIcon />
                  هاتف 375
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )
        }
      />

      {view === "phone" ? (
        <div className="grid justify-items-center gap-3">
          <p className="text-small text-muted-foreground">
            الصفحة نفسها داخل إطار عرضه 375 بكسل، فتعمل نقاط التوقف كما على
            الهاتف.
          </p>
          <iframe
            title="معاينة بعرض الهاتف"
            src="/dev/ui?embed=1"
            className="h-[812px] w-[375px] rounded-[2rem] border-8 border-foreground/80 bg-background shadow-overlay"
          />
        </div>
      ) : (
        <>
          <nav
            aria-label="أقسام الصفحة"
            className="sticky top-16 z-20 -mx-4 overflow-x-auto border-b bg-background/95 px-4 py-2 backdrop-blur max-lg:top-[6.75rem] max-sm:top-[6.5rem] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
          >
            <ul className="flex gap-1 whitespace-nowrap">
              {toc.map((t) => (
                <li key={t.id}>
                  <a
                    href={`#${t.id}`}
                    className="block rounded-md px-3 py-1.5 text-small text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <Foundations />
          <Buttons />
          <Inputs />
          <DemoForm />
          <Overlays />
          <DataDisplay />
          <States />
          <Tables />
          <LayoutParts />
        </>
      )}
    </div>
  );
}
