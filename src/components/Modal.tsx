import type { ReactNode } from "react";

type ModalProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
};

const Modal = ({
  open,
  title,
  subtitle,
  onClose,
  children,
  actions,
}: ModalProps) => {
  if (!open) return null;

  return (
    <div
      className="
    fixed
    inset-0
    z-50
    flex
    items-center
    justify-end
    bg-slate-900/10
    backdrop-blur-xs
    backdrop-saturate-150
    transition-all
    duration-300
  "
    >
      <div className="h-full w-2xl max-w-4xl overflow-hidden border-e border-e-slate-200 bg-white absolute left-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-1 text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            إغلاق
          </button>
        </div>

        <div className="p-6">{children}</div>

        {actions && (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
};

export default Modal;
