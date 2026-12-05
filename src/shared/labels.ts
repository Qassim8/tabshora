import type {
  AccountStanding,
  AdjustmentKind,
  AttendanceStatus,
  ChargeStatus,
  EmployeeKind,
  EmployeeStatus,
  EnrollmentStatus,
  ExpenseStatus,
  FeeItemKind,
  Gender,
  GuardianRelation,
  PaymentMethod,
  PaymentStatus,
  PermissionAction,
  PreferredContact,
  Resource,
  ScopeType,
  StudentStatus,
  SubscriptionStatus,
} from "./schemas";

export const genderLabels: Record<Gender, string> = {
  male: "ذكر",
  female: "أنثى",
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
  manual: "تعديل يدوي",
  late_fee: "غرامة تأخير",
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  draft: "مسودة",
  approved: "معتمد",
  cancelled: "ملغى",
  refunded: "مسترد",
};

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "نقداً",
  bank_transfer: "تحويل بنكي",
  card: "بطاقة",
  cheque: "شيك",
};

export const chargeStatusLabels: Record<ChargeStatus, string> = {
  paid: "مدفوع",
  partial: "مدفوع جزئياً",
  due: "مستحق",
  overdue: "متأخر",
  cancelled: "ملغى",
};

export const accountStandingLabels: Record<AccountStanding, string> = {
  clear: "مسدّد",
  due: "مستحق",
  partial: "مدفوع جزئياً",
  overdue: "متأخر",
};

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
  guardians: "أولياء الأمور",
  enrollments: "التسجيلات",
  fees: "الرسوم",
  payments: "سندات القبض",
  cashboxes: "الصناديق",
  expenses: "المصروفات",
  attendance: "الحضور",
  transport: "الترحيل",
  employees: "الموظفون",
  payroll: "الرواتب",
  reports: "التقارير",
  users: "المستخدمون",
  audit_log: "سجل التدقيق",
};

/** Audit actions written by the services. Unknown actions show as-is. */
export const auditActionLabels: Record<string, string> = {
  "student.register": "سجّل طالباً جديداً",
  "student.update": "عدّل بيانات طالب",
  "enrollment.transfer": "نقل طالباً إلى فرع آخر",
  "enrollment.withdraw": "سجّل انسحاب طالب",
  "charge.adjust": "أضاف خصماً أو غرامة على قسط",
  "charge.cancel": "ألغى قسطاً",
  "payment.create": "أنشأ سند قبض",
  "payment.approve": "اعتمد سند قبض",
  "payment.cancel": "ألغى سند قبض",
  "attendance.create": "سجّل الحضور",
  "attendance.update": "عدّل سجل الحضور",
};
