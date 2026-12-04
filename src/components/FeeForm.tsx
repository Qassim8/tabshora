import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";

const feeSchema = Yup.object().shape({
  studentName: Yup.string().required("مطلوب اسم الطالب"),
  className: Yup.string().required("مطلوب الصف"),
  dueDate: Yup.string().required("مطلوب تاريخ الاستحقاق"),
  amount: Yup.string().required("مطلوب المبلغ"),
  method: Yup.string().required("مطلوب طريقة الدفع"),
  status: Yup.string().required("مطلوب حالة الدفع"),
});

/** Legacy Formik form values; replaced when this form moves to RHF + Zod. */
export type FeeFormValues = {
  studentName: string;
  className: string;
  dueDate: string;
  amount: string;
  method: string;
  status: string;
};

const inputClass =
  "w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-500";
const labelClass = "space-y-2 text-sm text-slate-700";

const FeeForm = ({
  onSubmit,
}: {
  onSubmit: (values: FeeFormValues) => void;
}) => (
  <Formik
    initialValues={{
      studentName: "",
      className: "",
      dueDate: "",
      amount: "",
      method: "",
      status: "",
    }}
    validationSchema={feeSchema}
    onSubmit={(values, { resetForm }) => {
      onSubmit(values);
      resetForm();
    }}
  >
    {() => (
      <Form className="space-y-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>اسم الطالب</span>
            <Field
              className={inputClass}
              name="studentName"
              placeholder="أحمد مصطفى"
            />
            <ErrorMessage
              name="studentName"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>الصف</span>
            <Field
              className={inputClass}
              name="className"
              placeholder="الصف الرابع أ"
            />
            <ErrorMessage
              name="className"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>تاريخ الاستحقاق</span>
            <Field type="date" className={inputClass} name="dueDate" />
            <ErrorMessage
              name="dueDate"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>المبلغ</span>
            <Field
              className={inputClass}
              name="amount"
              placeholder="1200 جنيه"
            />
            <ErrorMessage
              name="amount"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>طريقة الدفع</span>
            <Field as="select" className={inputClass} name="method">
              <option value="">اختر الطريقة</option>
              <option value="كاش">كاش</option>
              <option value="فيزا">فيزا</option>
              <option value="محفظة إلكترونية">محفظة إلكترونية</option>
            </Field>
            <ErrorMessage
              name="method"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>حالة الدفع</span>
            <Field as="select" className={inputClass} name="status">
              <option value="">اختر الحالة</option>
              <option value="مدفوع">مدفوع</option>
              <option value="قيد الانتظار">قيد الانتظار</option>
              <option value="متأخر">متأخر</option>
            </Field>
            <ErrorMessage
              name="status"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-2xl bg-emerald-600 px-6 py-3 text-white transition hover:bg-emerald-700"
          >
            حفظ الرسوم
          </button>
        </div>
      </Form>
    )}
  </Formik>
);

export default FeeForm;
