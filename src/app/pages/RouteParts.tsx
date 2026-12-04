import { Navigate, useParams } from "react-router";
import { LoadingState } from "@/components/ui/states";

/** Shown while a lazy page chunk loads. */
export function PageFallback() {
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <LoadingState rows={6} />
    </div>
  );
}

/** Old /dashboard/* links keep working. */
export function LegacyRedirect() {
  const rest = useParams()["*"] ?? "";
  return <Navigate to={`/${rest}`} replace />;
}
