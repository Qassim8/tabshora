import { Link, useNavigate } from "react-router";
import { ArrowRightIcon, MapPinOffIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

/** Unknown address (inside or outside the shell). */
export default function NotFound() {
  const navigate = useNavigate();
  return (
    <div className="grid min-h-[60dvh] place-items-center p-6">
      <div className="grid max-w-md justify-items-center gap-4 text-center">
        <span
          aria-hidden
          className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground"
        >
          <MapPinOffIcon className="size-6" />
        </span>
        <p className="tabular text-caption font-medium text-muted-foreground">
          404
        </p>
        <h1 className="text-h2 font-semibold">لم نجد هذه الصفحة</h1>
        <p className="text-body text-muted-foreground">
          ربما تغيّر الرابط أو كُتب بشكل غير صحيح. الصفحات القديمة تحت /dashboard
          انتقلت إلى عناوين أقصر.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowRightIcon className="ltr:rotate-180" />
            رجوع
          </Button>
          <Link to="/" className={buttonVariants()}>
            لوحة التحكم
          </Link>
        </div>
      </div>
    </div>
  );
}
