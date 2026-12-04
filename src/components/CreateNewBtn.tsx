import { LuPlus } from "react-icons/lu";

const CreateNewBtn = ({
  page,
  onClick,
}: {
  page: string;
  onClick?: () => void;
}) => {
  return (
    <button
      onClick={onClick}
      className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 font-semibold text-white transition-colors duration-300 hover:cursor-pointer hover:bg-emerald-700"
    >
      <LuPlus />
      {`اضف ${page}`}
    </button>
  );
};

export default CreateNewBtn;
