export type Student = {
  id: number | string;
  name: string;
  class: string;
  gender: string;
  age: number;
  attendance: string;
  parent: string;
  fees: string;
  phone: string;
};

export type Teacher = {
  id?: number | string;
  name: string;
  specialist: string;
  classes: string[];
  email: string;
  phone: string;
  joined: string;
  experience: number;
};
