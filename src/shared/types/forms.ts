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

export type TeacherFormValues = {
  name: string;
  email: string;
  phone: string;
  specialist: string;
  joined: string;
  experience: string;
};

export type FeeFormValues = {
  studentName: string;
  className: string;
  dueDate: string;
  amount: string;
  method: string;
  status: string;
};
