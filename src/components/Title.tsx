import React from "react";
import CreateNewBtn from "./CreateNewBtn";

const Title = ({
  title,
  desc,
  page,
  onCreate,
}: {
  title: string;
  desc: string;
  page: string;
  onCreate?: () => void;
}) => {
  return (
    <div className="mt-5 flex justify-between items-center">
      <div>
        <h2 className="text-2xl font-bold">{title}</h2>
        <p className="text-slate-500">{desc}</p>
      </div>
      <CreateNewBtn page={page} onClick={onCreate} />
    </div>
  );
};

export default Title;
