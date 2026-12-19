import { useBranches, useSchoolSettings } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";
import type { ReceiptHeaderData } from "@/features/setup/components/ReceiptHeader";

/** The school's header for a printed report: the picked branch's address and phone when there is one. */
export function useReportHeader(): ReceiptHeaderData | null {
  const school = useSchoolSettings().data;
  const branchId = useAppContext((s) => s.branch);
  const branch = useBranches().data?.find((b) => b.id === branchId);
  if (!school) return null;
  return {
    name: school.name,
    logoAttachmentId: school.logoAttachmentId,
    address: branch?.address ?? school.address,
    phone: branch?.phone ?? school.phone,
    taxNumber: school.taxNumber,
    commercialRegister: school.commercialRegister,
    receiptFooter: null,
  };
}
