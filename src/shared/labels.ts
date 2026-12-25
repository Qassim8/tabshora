import type {
  AccountStanding,
  FamilyFilter,
  WithdrawalReason,
  WithdrawalPolicy,
  RefundPolicy,
  SiblingOrderBy,
  AdjustmentKind,
  AttendanceStatus,
  ChargeStatus,
  EmployeeKind,
  EmployeeStatus,
  EnrollmentStatus,
  ExpenseStatus,
  FeeItemKind,
  DocumentType,
  Gender,
  GenderPolicy,
  GuardianRelation,
  IdentityField,
  JournalEntryType,
  PaymentMethod,
  PaymentStatus,
  PermissionAction,
  PreferredContact,
  Resource,
  ScopeType,
  SectionGender,
  StudentStatus,
  SubscriptionStatus,
  RegistrationStatus,
} from "./schemas";

export const genderLabels: Record<Gender, string> = {
  male: "ذكر",
  female: "أنثى",
};

export const genderPolicyLabels: Record<GenderPolicy, string> = {
  mixed: "مختلط",
  separated: "فصل البنين عن البنات",
  boys: "بنين فقط",
  girls: "بنات فقط",
};

export const sectionGenderLabels: Record<SectionGender, string> = {
  mixed: "مختلطة",
  boys: "بنين",
  girls: "بنات",
};

export const documentTypeLabels: Record<DocumentType, string> = {
  national_id: "هوية وطنية",
  residence_permit: "إقامة",
  passport: "جواز سفر",
  birth_certificate: "شهادة ميلاد",
  other: "وثيقة أخرى",
};

export const identityFieldLabels: Record<IdentityField, string> = {
  nationality: "الجنسية",
  documentType: "نوع الوثيقة",
  documentNumber: "رقم الوثيقة",
  issueDate: "تاريخ الإصدار",
  issuePlace: "مكان الإصدار",
  placeOfBirth: "مكان الميلاد",
  motherFullName: "اسم الأم",
  photo: "الصورة",
};

export const studentStatusLabels: Record<StudentStatus, string> = {
  active: "نشط",
  withdrawn: "منسحب",
  graduated: "متخرج",
  suspended: "موقوف",
};

export const enrollmentStatusLabels: Record<EnrollmentStatus, string> = {
  active: "نشط",
  transferred: "منقول",
  withdrawn: "منسحب",
  promoted: "مُرفّع",
  graduated: "متخرج",
};

export const withdrawalReasonLabels: Record<WithdrawalReason, string> = {
  relocation: "انتقال الأسرة إلى مدينة أخرى",
  other_school: "الانتقال إلى مدرسة أخرى",
  financial: "أسباب مالية",
  academic: "أسباب دراسية",
  health: "أسباب صحية",
  other: "سبب آخر",
};

export const guardianRelationLabels: Record<GuardianRelation, string> = {
  father: "الأب",
  mother: "الأم",
  brother: "الأخ",
  sister: "الأخت",
  uncle: "العم/الخال",
  aunt: "العمة/الخالة",
  grandparent: "الجد/الجدة",
  other: "أخرى",
};

export const preferredContactLabels: Record<PreferredContact, string> = {
  phone: "اتصال هاتفي",
  whatsapp: "واتساب",
  sms: "رسالة نصية",
  email: "بريد إلكتروني",
};

export const feeItemKindLabels: Record<FeeItemKind, string> = {
  tuition: "رسوم دراسية",
  registration: "رسوم تسجيل",
  books: "كتب",
  uniform: "زي مدرسي",
  activities: "أنشطة",
  transport: "ترحيل",
  other: "أخرى",
};

export const adjustmentKindLabels: Record<AdjustmentKind, string> = {
  sibling: "خصم إخوة",
  staff_child: "خصم أبناء موظفين",
  scholarship: "منحة",
  manual: "خصم يدوي",
  late_fee: "غرامة تأخير",
  withdrawal_waiver: "إعفاء عند الانسحاب",
  payer_transfer: "نقل إلى ولي أمر آخر",
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  draft: "مسودة",
  approved: "مدفوع",
  cancelled: "ملغى",
  refunded: "مسترد",
};

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "نقداً",
  bank_transfer: "تحويل بنكي",
  card: "بطاقة",
  cheque: "شيك",
  payroll_deduction: "خصم من الراتب",
  bankak_sdg: "تحويل بنكك (جنيه سوداني)",
};

/** «القيود اليومية» (DEC-048): what an entry is, and the filter's choices. */
export const journalEntryTypeLabels: Record<JournalEntryType, string> = {
  fee_collection: "تحصيل الرسوم",
  fee_cancellation: "إلغاء إيصال",
  fee_refund: "استرداد رسوم",
  expense: "مصروف",
  expense_cancellation: "إلغاء مصروف",
  other: "أخرى",
};

export const chargeStatusLabels: Record<ChargeStatus, string> = {
  paid: "مدفوعة",
  partial: "مدفوعة جزئياً",
  unpaid: "غير مدفوعة",
  cancelled: "ملغى",
};

/** Payment status of a family and its children (DEC-024). */
export const accountStandingLabels: Record<AccountStanding, string> = {
  overdue: "متأخر",
  remaining: "عليه متبقٍ",
  paid: "مسدد",
  none: "بلا رسوم",
};

export const scheduleLineStateLabels: Record<
  "paid" | "partial" | "upcoming" | "overdue",
  string
> = {
  paid: "مدفوعة",
  partial: "مدفوعة جزئياً",
  upcoming: "قادمة",
  overdue: "متأخرة",
};

export const withdrawalPolicyLabels: Record<WithdrawalPolicy, string> = {
  keep_full: "يبقى المتبقي على ولي الأمر",
  waive_unpaid: "إعفاء غير المدفوع عند الانسحاب",
};

export const refundPolicyLabels: Record<RefundPolicy, string> = {
  none: "لا رصيد دائن",
  manual: "استرداد يدوي",
  family_credit: "رصيد لولي الأمر",
};

export const siblingOrderByLabels: Record<SiblingOrderBy, string> = {
  enrollment: "حسب ترتيب التسجيل",
  age: "حسب العمر",
};

const ORDINALS = [
  "الأول",
  "الثاني",
  "الثالث",
  "الرابع",
  "الخامس",
  "السادس",
  "السابع",
  "الثامن",
  "التاسع",
  "العاشر",
];

/** «الابن الرابع في الأسرة (حسب ترتيب التسجيل)» (DEC-027). */
export function siblingPositionText(order: number, by: SiblingOrderBy): string {
  const nth = ORDINALS[order - 1] ?? `رقم ${order}`;
  return `الابن ${nth} بين إخوته (${siblingOrderByLabels[by]})`;
}

export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: "حاضر",
  absent: "غائب",
  late: "متأخر",
  excused: "غائب بعذر",
};

export const employeeKindLabels: Record<EmployeeKind, string> = {
  teacher: "معلم",
  admin: "إداري",
  worker: "عامل",
  driver: "سائق",
  transport_supervisor: "مشرف ترحيل",
};

export const employeeStatusLabels: Record<EmployeeStatus, string> = {
  active: "على رأس العمل",
  on_leave: "في إجازة",
  terminated: "منتهية خدمته",
};

export const registrationStatusLabels: Record<RegistrationStatus, string> = {
  pending: "لم يُدخل",
  entered: "تم إدخاله",
  needs_fix: "يحتاج تصحيح",
};

export const subscriptionStatusLabels: Record<SubscriptionStatus, string> = {
  active: "نشط",
  suspended: "موقوف",
  ended: "منتهٍ",
};

export const expenseStatusLabels: Record<ExpenseStatus, string> = {
  recorded: "مسجّل",
  cancelled: "ملغى",
};

export const permissionActionLabels: Record<PermissionAction, string> = {
  view: "عرض",
  create: "إنشاء",
  update: "تعديل",
  approve: "اعتماد",
  cancel: "إلغاء",
  export: "تصدير",
  backdate: "تاريخ سابق",
  refund: "استرداد",
  cancel_closed: "إلغاء إيصال من يوم سابق",
};

export const scopeTypeLabels: Record<ScopeType, string> = {
  school: "المدرسة",
  branch: "فرع",
  section: "شعبة",
  route: "مسار ترحيل",
};

export const resourceLabels: Record<Resource, string> = {
  school_settings: "إعدادات المدرسة",
  branches: "الفروع",
  academic: "الشؤون الأكاديمية",
  students: "الطلاب",
  student_sensitive: "بيانات الطالب الحساسة",
  student_identity: "بيانات هوية الطالب",
  external_platform: "المنصات الخارجية",
  guardians: "أولياء الأمور",
  enrollments: "التسجيلات",
  fees: "الرسوم",
  finance_settings: "إعدادات المالية",
  payments: "الإيصالات",
  cashboxes: "الصناديق",
  expenses: "المصروفات",
  expense_categories: "تصنيفات المصروفات",
  canteen: "المقصف",
  attendance: "الحضور",
  transport: "الترحيل",
  employees: "الموظفون",
  payroll: "الرواتب",
  reports: "التقارير",
  oversight: "تقارير الرقابة",
  users: "المستخدمون",
  audit_log: "سجل العمليات",
};

/** Audit actions written by the services. Unknown actions show as-is. */
export const auditActionLabels: Record<string, string> = {
  "school.update": "عدّل بيانات المدرسة",
  "branch.create": "أضاف فرعاً",
  "branch.update": "عدّل بيانات فرع",
  "branch.archive": "أرشف فرعاً",
  "branch.restore": "استعاد فرعاً",
  "year.create": "أنشأ عاماً دراسياً",
  "year.update": "عدّل عاماً دراسياً",
  "year.set_current": "عيّن العام الدراسي الحالي",
  "year.archive": "أرشف عاماً دراسياً",
  "structure.template": "أنشأ الهيكل الدراسي الجاهز",
  "stage.create": "أضاف مرحلة دراسية",
  "stage.rename": "غيّر اسم مرحلة",
  "stage.reorder": "غيّر ترتيب مرحلة",
  "stage.delete": "حذف مرحلة",
  "stage.archive": "أرشف مرحلة",
  "grade.create": "أضاف صفاً",
  "grade.rename": "غيّر اسم صف",
  "grade.reorder": "غيّر ترتيب صف",
  "grade.delete": "حذف صفاً",
  "grade.archive": "أرشف صفاً",
  "section.create": "أضاف شعبة",
  "section.update": "عدّل شعبة",
  "section.copy": "نسخ هيكل الشعب إلى عام آخر",
  "section.archive": "أرشف شعبة",
  "section.delete": "حذف شعبة",
  "student.register": "سجّل طالباً جديداً",
  "family.register": "سجّل أسرة (ولي أمر وأبناء)",
  "student.update": "عدّل بيانات طالب",
  "student.identity.update": "عدّل بيانات هوية طالب",
  "student.identity.export": "صدّر بيانات الهوية إلى Excel",
  "platform.create": "أنشأ منصة خارجية",
  "platform.update": "عدّل منصة خارجية",
  "platform.assign": "كلّف موظفاً بإدخال شعبة",
  "platform.registration.entered": "سجّل إدخال طالب في منصة خارجية",
  "platform.registration.needs_fix":
    "علّم طالباً بأنه يحتاج تصحيحاً في منصة خارجية",
  "platform.registration.pending": "أعاد طالباً إلى «لم يُدخل» في منصة خارجية",
  "enrollment.transfer": "نقل طالباً إلى شعبة أو فرع آخر",
  "enrollment.reenroll": "أعاد تسجيل طالب منسحب",
  "student.export": "صدّر سجل الطلاب إلى Excel",
  "student.import": "استورد طلاباً من ملف Excel",
  "enrollment.withdraw": "سجّل انسحاب طالب",
  "charge.adjust": "أضاف خصماً أو غرامة على رسوم طالب",
  "charge.adjust_cancel": "ألغى خصماً على رسوم طالب",
  "charge.cancel": "ألغى رسوماً لطالب",
  "student.fees": "حدّد رسوم طالب",
  "student.payer_change": "غيّر الدافع ونقل الرسوم غير المدفوعة",
  "family.opening_balance": "أضاف رصيداً سابقاً على ولي أمر",
  "family.schedule": "غيّر مواعيد الدفع",
  "finance.reallocate": "نقل مدفوعاً بين رسوم الأبناء بعد خصم أو إلغاء",
  "finance.credit_applied": "استخدم رصيد ولي الأمر على رسوم جديدة",
  "finance.policy": "عدّل سياسات المالية",
  "price_list.save": "حدّث أسعار الصفوف",
  "price_list.copy": "نسخ أسعار الصفوف من عام سابق",
  "price_list.apply": "طبّق أسعار الصفوف على طلاب بلا رسوم",
  "discount_preset.create": "أضاف خصماً جاهزاً",
  "discount_preset.update": "عدّل خصماً جاهزاً",
  "discount_preset.archive": "أرشف خصماً جاهزاً",
  "fee_item.create": "أضاف نوع رسوم",
  "fee_item.update": "عدّل نوع رسوم",
  "fee_item.archive": "أرشف نوع رسوم",
  "payment.create": "أنشأ إيصالاً",
  "payment.approve": "اعتمد إيصالاً",
  "payment.cancel": "ألغى إيصالاً",
  "payment.cancel_after_closing": "ألغى إيصالاً من يوم سابق",
  "user.create": "أضاف مستخدماً",
  "user.update": "عدّل بيانات مستخدم أو دوره",
  "user.disable": "عطّل حساب مستخدم",
  "user.enable": "فعّل حساب مستخدم",
  "user.reset_password": "أنشأ كلمة مرور جديدة لمستخدم",
  "user.change_password": "غيّر كلمة مروره",
  "user.unlock": "فكّ قفل حساب مستخدم",
  "payment.backdate": "سجّل إيصالاً بتاريخ سابق",
  "payment.refund": "سجّل استرداداً من إيصال",
  "expense.create": "سجّل مصروفاً",
  "expense.update": "عدّل مصروفاً",
  "expense.cancel": "ألغى مصروفاً",
  "expense.cancel_after_closing": "ألغى مصروفاً من يوم سابق",
  "expense_category.create": "أضاف تصنيف مصروفات",
  "expense_category.enable": "فعّل تصنيف مصروفات",
  "expense_category.disable": "عطّل تصنيف مصروفات",
  "expense_category.delete": "حذف تصنيف مصروفات",
  "canteen_revenue.create": "سجّل إيراد المقصف",
  "canteen_revenue.update": "عدّل إيراد المقصف",
  "canteen_revenue.cancel": "ألغى إيراد المقصف",
  "canteen_purchase.create": "سجّل مشتريات للمقصف",
  "canteen_purchase.update": "عدّل مشتريات المقصف",
  "canteen_purchase.cancel": "ألغى مشتريات للمقصف",
  "cash.close": "أقفل صندوق اليوم",
  "cash.reopen": "أعاد فتح يوم مقفل",
  "finance.templates": "عدّل رسائل واتساب",
  "attendance.create": "سجّل الحضور",
  "attendance.update": "عدّل سجل الحضور",
  "attendance.notify": "أبلغ ولي الأمر بالغياب",
  "attendance.policy": "عدّل إعدادات متابعة الغياب",
};

/** Filters of the families list. */
export const familyFilterLabels: Record<FamilyFilter, string> = {
  overdue: "عليهم متأخرات",
  remaining: "عليهم متبقٍ",
  paid: "مسددون",
  no_schedule: "بلا مواعيد دفع",
};
