/** The colour of a series beside its name; the text keeps its own colour. */
export function ChartKey({
  color,
  children,
}: {
  color: string;
  children: string;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className="size-3 shrink-0 rounded-sm"
        style={{ background: color }}
      />
      {children}
    </span>
  );
}
