import type { ReactNode } from "react";
import { useModule } from "@/hooks/useModule";
import type { ModuleKey } from "@/shared/modules";

/** Renders its children only while the product module is switched on. */
export function IfModule({
  module,
  children,
}: {
  module: ModuleKey;
  children: ReactNode;
}) {
  return useModule(module) ? children : null;
}
