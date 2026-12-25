/** On a phone the row may be wider than its box: the current view shows. */
const reveal = (tab: HTMLButtonElement | null) =>
  tab?.scrollIntoView?.({ block: "nearest", inline: "center" });

/**
 * The views of one page that the sidebar also links to («المحاسبة»،
 * «المقصف»): a row that scrolls inside its own box on a phone. One view
 * needs no row.
 */
export function ViewTabs<K extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly (readonly [K, string])[];
  value: K;
  onChange: (key: K) => void;
}) {
  if (tabs.length < 2) return null;
  return (
    <div className="max-w-full overflow-x-auto">
      <div
        role="tablist"
        aria-label={label}
        className="flex w-fit gap-1 rounded-lg bg-muted p-1"
      >
        {tabs.map(([key, text]) => (
          <button
            key={key}
            ref={key === value ? reveal : undefined}
            type="button"
            role="tab"
            aria-selected={key === value}
            onClick={() => onChange(key)}
            className={
              key === value
                ? "h-11 rounded-md bg-background px-4 text-sm font-semibold whitespace-nowrap shadow-sm sm:h-9 sm:px-5"
                : "h-11 rounded-md px-4 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground sm:h-9 sm:px-5"
            }
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
