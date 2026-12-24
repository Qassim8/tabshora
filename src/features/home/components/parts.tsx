import type { ReactNode } from "react";
import { Link } from "react-router";
import { MoneyText } from "@/components/ui/money-text";
import { money } from "@/shared/money";
import type { CurrencyCode } from "@/shared/schemas";

export const Cash = ({
  minor,
  currency,
}: {
  minor: number;
  currency: CurrencyCode;
}) => <MoneyText value={money(minor, currency)} />;

/** The figures at the top of a home: two to a row, then all in one. */
export const Tiles = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <section
    aria-label={label}
    className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4"
  >
    {children}
  </section>
);

/** Two blocks side by side on a wide screen; a missing one leaves no hole. */
export const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-2">
    {children}
  </div>
);

/** The page behind a block. */
export const More = ({ to, children }: { to: string; children: string }) => (
  <Link
    to={to}
    className="inline-flex items-center rounded-sm text-small font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:min-h-11"
  >
    {children}
  </Link>
);

/** A figure that opens the list behind it. */
export const TileLink = ({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) => (
  <Link
    to={to}
    className="grid rounded-xl transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
  >
    {children}
  </Link>
);

export const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
    {children}
  </p>
);
