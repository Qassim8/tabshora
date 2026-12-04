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
      className="flex justify-center items-center gap-2 text-white bg-emerald-600 font-semibold py-2.5 px-6 rounded-xl transition-colors duration-300 hover:bg-emerald-700 hover:cursor-pointer"
    >
      <LuPlus />
      {`اضف ${page}`}
    </button>
  );
};

export default CreateNewBtn;
