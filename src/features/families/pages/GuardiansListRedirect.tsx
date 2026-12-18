import { Navigate, useSearchParams } from "react-router";

/** Old «أولياء الأمور» list: it is now «تحصيل الرسوم» (DEC-028). */
export default function GuardiansListRedirect() {
  const [params] = useSearchParams();
  const q = params.get("q");
  return (
    <Navigate
      to={q ? `/families?q=${encodeURIComponent(q)}` : "/families"}
      replace
    />
  );
}
