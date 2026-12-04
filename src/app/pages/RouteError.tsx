import { isRouteErrorResponse, useNavigate, useRouteError } from "react-router";
import { ArrowRightIcon, RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import NotFound from "./NotFound";

/** Error boundary of the router: a page crashed or failed to load. */
export default function RouteError() {
  const error = useRouteError();
  const navigate = useNavigate();

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;

  // A new deployment can remove the old lazy chunks: reloading fixes it.
  const chunkFailed =
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed/i.test(
      error.message,
    );

  return (
    <div className="grid min-h-[60dvh] place-items-center p-6">
      <div
        role="alert"
        className="grid max-w-md justify-items-center gap-4 text-center"
      >
        <span
          aria-hidden
          className="grid size-14 place-items-center rounded-full bg-destructive-subtle text-destructive"
        >
          <TriangleAlertIcon className="size-6" />
        </span>
        <h1 className="text-h2 font-semibold">
          {chunkFailed ? "صدرت نسخة أحدث من النظام" : "حدث خطأ في هذه الصفحة"}
        </h1>
        <p className="text-body text-muted-foreground">
          {chunkFailed
            ? "أعد تحميل الصفحة لتحصل على النسخة الأحدث."
            : "جرّب إعادة التحميل، وإن تكرر الخطأ فأبلغ الدعم الفني بما كنت تفعله."}
        </p>
        {import.meta.env.DEV && error instanceof Error && (
          <pre
            dir="ltr"
            className="max-h-40 w-full overflow-auto rounded-md bg-muted p-3 text-start text-caption"
          >
            {error.message}
          </pre>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowRightIcon className="ltr:rotate-180" />
            رجوع
          </Button>
          <Button onClick={() => window.location.reload()}>
            <RotateCwIcon />
            إعادة التحميل
          </Button>
        </div>
      </div>
    </div>
  );
}
