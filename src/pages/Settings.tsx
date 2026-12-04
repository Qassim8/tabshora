import { useState } from "react";
import { PageHeader } from "@/components/ui/page-header";

const Settings = () => {
  const [theme, setTheme] = useState("default");

  return (
    <div className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="الإعدادات"
        description="معلومات الحساب والمدرسة وتفضيلات العرض."
      />

      <div className="space-y-5">
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow">
          <div>
            <h2 className="text-xl font-bold">معلومات الملف الشخصي</h2>
            <p className="mt-1 text-slate-500">
              الاسم والبريد والعنوان ورقم الهاتف
            </p>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-700">
              الاسم الكامل
              <input
                type="text"
                placeholder="أ. فاطمة الصادق"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              البريد الإلكتروني
              <input
                type="email"
                placeholder="fatima@example.com"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              العنوان
              <input
                type="text"
                placeholder="الرياض، المملكة العربية السعودية"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              رقم الهاتف
              <input
                type="tel"
                placeholder="0501234567"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow">
          <div>
            <h2 className="text-xl font-bold">معلومات المدرسة</h2>
            <p className="mt-1 text-slate-500">
              اسم المدرسة، البريد، الموقع، وتوقيع المدير
            </p>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-700">
              اسم المدرسة
              <input
                type="text"
                placeholder="مدرسة النور الدولية"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              بريد المدرسة
              <input
                type="email"
                placeholder="info@school.com"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              الموقع الإلكتروني
              <input
                type="url"
                placeholder="www.schoolwebsite.com"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-2 text-sm text-slate-700">
              توقيع المدير
              <input
                type="text"
                placeholder="أ. خالد القرشي"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition outline-none focus:border-emerald-500"
              />
            </label>
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold">الثيم والعرض</h2>
              <p className="mt-1 text-slate-500">
                اختر الوضع الداكن أو الفاتح أو الافتراضي للعرض
              </p>
            </div>
            <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              الوضع الحالي:{" "}
              {theme === "dark"
                ? "داكن"
                : theme === "light"
                  ? "فاتح"
                  : "افتراضي"}
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`rounded-2xl border border-slate-200 px-5 py-3 text-sm font-semibold transition ${
                theme === "dark"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              داكن
            </button>
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`rounded-2xl border border-slate-200 px-5 py-3 text-sm font-semibold transition ${
                theme === "light"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              فاتح
            </button>
            <button
              type="button"
              onClick={() => setTheme("default")}
              className={`rounded-2xl border border-slate-200 px-5 py-3 text-sm font-semibold transition ${
                theme === "default"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              افتراضي
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};

export default Settings;
