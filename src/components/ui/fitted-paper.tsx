import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A printed document drawn at its paper width and scaled down to fit its
 * box (CSS zoom), so a phone shows the whole page instead of a cut part.
 */
function FittedPaper({
  paperWidth,
  children,
}: {
  paperWidth: number;
  children: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const zoom = width !== null && width < paperWidth ? width / paperWidth : 1;
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-muted/50 p-2 sm:p-4">
      <div ref={boxRef} className="w-full min-w-0">
        <div className="mx-auto w-fit shadow-md" style={{ zoom }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export { FittedPaper };
