import type { ComponentType } from "react";
import { useSearchParams } from "react-router";
import { AbsencesView } from "../components/AbsencesView";
import { CalendarView } from "../components/CalendarView";
import { DayView } from "../components/DayView";
import { FollowUpView } from "../components/FollowUpView";
import { RegisterView } from "../components/RegisterView";

const VIEWS: Record<string, ComponentType> = {
  calendar: CalendarView,
  follow: FollowUpView,
  section: RegisterView,
  report: AbsencesView,
};

/**
 * «الحضور» (DEC-051, DEC-052): the day, where each section is recorded, and by
 * `?tab=`: the month's calendar, who to follow up, a section's month, and
 * «سجل الغياب» of a period.
 */
export default function AttendancePage() {
  const [params] = useSearchParams();
  const View = VIEWS[params.get("tab") ?? ""] ?? DayView;
  return <View />;
}
