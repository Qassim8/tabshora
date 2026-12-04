import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";

const studentSchema = Yup.object().shape({
  name: Yup.string().required("مطلوب اسم الطالب"),
  className: Yup.string().required("مطلوب الصف"),
  birthDate: Yup.string().required("مطلوب تاريخ الميلاد"),
  gender: Yup.string().required("مطلوب الجنس"),
  phone: Yup.string().required("مطلوب رقم الهاتف"),
  parentName: Yup.string().required("مطلوب اسم ولي الأمر"),
  parentPhone: Yup.string().required("مطلوب رقم ولي الأمر"),
  feesAmount: Yup.string().required("مطلوب المبلغ"),
  feesStatus: Yup.string().required("مطلوب حالة الدفع"),
});

/** Legacy Formik form values; replaced when this form moves to RHF + Zod. */
export type StudentFormValues = {
  name: string;
  className: string;
  birthDate: string;
  gender: string;
  phone: string;
  parentName: string;
  parentPhone: string;
  feesAmount: string;
  feesStatus: string;
};

const inputClass =
  "w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-500";
const labelClass = "space-y-2 text-sm text-slate-700";

export const CreateStudentForm = ({
  onSubmit,
}: {
  onSubmit: (values: StudentFormValues) => void;
}) => (
  <Formik
    initialValues={{
      name: "",
      className: "",
      birthDate: "",
      gender: "",
      phone: "",
      parentName: "",
      parentPhone: "",
      feesAmount: "",
      feesStatus: "",
    }}
    validationSchema={studentSchema}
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
            <Field className={inputClass} name="name" placeholder="أحمد محمد" />
            <ErrorMessage
              name="name"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>الصف</span>
            <Field
              className={inputClass}
              name="className"
              placeholder="الصف الثالث أ"
            />
            <ErrorMessage
              name="className"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>تاريخ الميلاد</span>
            <Field type="date" className={inputClass} name="birthDate" />
            <ErrorMessage
              name="birthDate"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>الجنس</span>
            <Field as="select" className={inputClass} name="gender">
              <option value="">اختر الجنس</option>
              <option value="ذكر">ذكر</option>
              <option value="أنثى">أنثى</option>
            </Field>
            <ErrorMessage
              name="gender"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>الهاتف</span>
            <Field
              className={inputClass}
              name="phone"
              placeholder="0501234567"
            />
            <ErrorMessage
              name="phone"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>المجموع الكلي</span>
            <Field
              className={inputClass}
              name="feesAmount"
              placeholder="1200 جنيه"
            />
            <ErrorMessage
              name="feesAmount"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>اسم ولي الأمر</span>
            <Field
              className={inputClass}
              name="parentName"
              placeholder="محمد علي"
            />
            <ErrorMessage
              name="parentName"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>هاتف ولي الأمر</span>
            <Field
              className={inputClass}
              name="parentPhone"
              placeholder="0551234567"
            />
            <ErrorMessage
              name="parentPhone"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>حالة الرسوم</span>
            <Field as="select" className={inputClass} name="feesStatus">
              <option value="">اختر الحالة</option>
              <option value="مدفوعة">مدفوعة</option>
              <option value="قيد الانتظار">قيد الانتظار</option>
              <option value="متأخرة">متأخرة</option>
            </Field>
            <ErrorMessage
              name="feesStatus"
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
            حفظ الطالب
          </button>
        </div>
      </Form>
    )}
  </Formik>
);

export const EditStudentForm = ({
  initialValues,
  onSubmit,
}: {
  initialValues: StudentFormValues;
  onSubmit: (values: StudentFormValues) => void;
}) => (
  <Formik
    initialValues={initialValues}
    validationSchema={studentSchema}
    onSubmit={(values) => onSubmit(values)}
  >
    <Form className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className={labelClass}>
          <span>اسم الطالب</span>
          <Field className={inputClass} name="name" />
          <ErrorMessage
            name="name"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>الصف</span>
          <Field className={inputClass} name="className" />
          <ErrorMessage
            name="className"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>تاريخ الميلاد</span>
          <Field type="date" className={inputClass} name="birthDate" />
          <ErrorMessage
            name="birthDate"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className={labelClass}>
          <span>الجنس</span>
          <Field as="select" className={inputClass} name="gender">
            <option value="">اختر الجنس</option>
            <option value="ذكر">ذكر</option>
            <option value="أنثى">أنثى</option>
          </Field>
          <ErrorMessage
            name="gender"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>الهاتف</span>
          <Field className={inputClass} name="phone" />
          <ErrorMessage
            name="phone"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>المجموع الكلي</span>
          <Field className={inputClass} name="feesAmount" />
          <ErrorMessage
            name="feesAmount"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className={labelClass}>
          <span>اسم ولي الأمر</span>
          <Field className={inputClass} name="parentName" />
          <ErrorMessage
            name="parentName"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>هاتف ولي الأمر</span>
          <Field className={inputClass} name="parentPhone" />
          <ErrorMessage
            name="parentPhone"
            component="div"
            className="text-sm text-red-600"
          />
        </div>
        <div className={labelClass}>
          <span>حالة الرسوم</span>
          <Field as="select" className={inputClass} name="feesStatus">
            <option value="">اختر الحالة</option>
            <option value="مدفوعة">مدفوعة</option>
            <option value="قيد الانتظار">قيد الانتظار</option>
            <option value="متأخرة">متأخرة</option>
          </Field>
          <ErrorMessage
            name="feesStatus"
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
          تحديث الطالب
        </button>
      </div>
    </Form>
  </Formik>
);
