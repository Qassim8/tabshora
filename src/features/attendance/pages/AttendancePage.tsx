import { useSearchParams } from "react-router";
import { AbsencesView } from "../components/AbsencesView";
import { DayView } from "../components/DayView";

/**
 * «الحضور» (DEC-051): the day, where each section is recorded, and
 * `?tab=report`, «سجل الغياب» of a period.
 */
export default function AttendancePage() {
  const [params] = useSearchParams();
  return params.get("tab") === "report" ? <AbsencesView /> : <DayView />;
}
