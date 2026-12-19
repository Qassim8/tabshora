import type { ReactNode } from "react";
import { PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageSection } from "@/components/ui/page-section";

/** A titled report with its one button «تصدير وطباعة». */
export function ReportSection({
  title,
  description,
  onOutput,
  outputDisabled,
  children,
}: {
  title: string;
  description?: ReactNode;
  onOutput: () => void;
  outputDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <PageSection
      title={title}
      description={description}
      actions={
        <Button
          variant="outline"
          disabled={outputDisabled}
          onClick={onOutput}
        >
          <PrinterIcon aria-hidden />
          تصدير وطباعة
        </Button>
      }
    >
      {children}
    </PageSection>
  );
}
