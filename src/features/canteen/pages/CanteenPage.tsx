import { useSearchParams } from "react-router";
import { ReportView } from "../components/ReportView";
import { WeekView } from "../components/WeekView";

/**
 * «المقصف» (DEC-049, DEC-050): the week, where the daily revenue and the
 * invoices are entered, and `?tab=report`, what a day, week, month, quarter
 * or year came to.
 */
export default function CanteenPage() {
  const [params] = useSearchParams();
  return params.get("tab") === "report" ? <ReportView /> : <WeekView />;
}
