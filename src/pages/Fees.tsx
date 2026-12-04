import React from "react";
import Title from "../components/Title";
import CreateStudentFeesModal from "../components/CreateStudentFeesModal";

const Fees = () => {
  return (
    <main className="container">
      <Title
        title="المعلمين"
        desc=" قم بادراة ومتابعة جميع معلمي المدرسة من مكان واحد"
        page="معلم"
      />
    </main>
  );
};

export default Fees;
