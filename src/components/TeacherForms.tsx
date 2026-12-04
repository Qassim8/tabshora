import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";

const teacherSchema = Yup.object().shape({
  name: Yup.string().required("مطلوب اسم المعلم"),
  email: Yup.string()
    .email("بريد غير صالح")
    .required("مطلوب البريد الإلكتروني"),
  phone: Yup.string().required("مطلوب رقم الهاتف"),
  specialist: Yup.string().required("مطلوب التخصص"),
  joined: Yup.string().required("مطلوب تاريخ الانضمام"),
  experience: Yup.number().required("مطلوب سنوات الخبرة"),
});

/** Legacy Formik form values; replaced when this form moves to RHF + Zod. */
export type TeacherFormValues = {
  name: string;
  email: string;
  phone: string;
  specialist: string;
  joined: string;
  experience: string;
};

const inputClass =
  "w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-500";
const labelClass = "space-y-2 text-sm text-slate-700";

export const CreateTeacherForm = ({
  onSubmit,
}: {
  onSubmit: (values: TeacherFormValues) => void;
}) => (
  <Formik
    initialValues={{
      name: "",
      email: "",
      phone: "",
      specialist: "",
      joined: "",
      experience: "",
    }}
    validationSchema={teacherSchema}
    onSubmit={(values, { resetForm }) => {
      onSubmit(values);
      resetForm();
    }}
  >
    {() => (
      <Form className="space-y-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>اسم المعلم</span>
            <Field
              className={inputClass}
              name="name"
              placeholder="محمد إبراهيم"
            />
            <ErrorMessage
              name="name"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>البريد الإلكتروني</span>
            <Field
              className={inputClass}
              name="email"
              placeholder="mohamed@tabshora.com"
            />
            <ErrorMessage
              name="email"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>الهاتف</span>
            <Field
              className={inputClass}
              name="phone"
              placeholder="01123456789"
            />
            <ErrorMessage
              name="phone"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>التخصص</span>
            <Field
              className={inputClass}
              name="specialist"
              placeholder="رياضيات"
            />
            <ErrorMessage
              name="specialist"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>تاريخ الانضمام</span>
            <Field type="date" className={inputClass} name="joined" />
            <ErrorMessage
              name="joined"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>سنوات الخبرة</span>
            <Field
              type="number"
              className={inputClass}
              name="experience"
              placeholder="5"
            />
            <ErrorMessage
              name="experience"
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
            حفظ المعلم
          </button>
        </div>
      </Form>
    )}
  </Formik>
);

export const EditTeacherForm = ({
  initialValues,
  onSubmit,
}: {
  initialValues: TeacherFormValues;
  onSubmit: (values: TeacherFormValues) => void;
}) => (
  <Formik
    initialValues={initialValues}
    validationSchema={teacherSchema}
    onSubmit={(values) => onSubmit(values)}
  >
    {() => (
      <Form className="space-y-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>اسم المعلم</span>
            <Field className={inputClass} name="name" />
            <ErrorMessage
              name="name"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>البريد الإلكتروني</span>
            <Field className={inputClass} name="email" />
            <ErrorMessage
              name="email"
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
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={labelClass}>
            <span>التخصص</span>
            <Field className={inputClass} name="specialist" />
            <ErrorMessage
              name="specialist"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>تاريخ الانضمام</span>
            <Field type="date" className={inputClass} name="joined" />
            <ErrorMessage
              name="joined"
              component="div"
              className="text-sm text-red-600"
            />
          </div>
          <div className={labelClass}>
            <span>سنوات الخبرة</span>
            <Field type="number" className={inputClass} name="experience" />
            <ErrorMessage
              name="experience"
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
            تحديث المعلم
          </button>
        </div>
      </Form>
    )}
  </Formik>
);
