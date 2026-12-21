import * as React from "react";
import { cn } from "@/lib/utils";
import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  UnsavedScopeContext,
  type UnsavedScope,
} from "@/stores/unsavedChanges";

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:[--tw-animation-delay:var(--sheet-resume,0ms)]",
        className,
      )}
      {...props}
    />
  );
}

const sheetSizes = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-4xl",
} as const;

/**
 * Logical sides: in RTL "start" is the right edge and "end" the left.
 * Side drawers take the full screen below `sm` (phones), per the UI brief.
 */
function SheetContent({
  className,
  children,
  side = "end",
  size = "md",
  showCloseButton = true,
  resumeMs = 0,
  style,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "start" | "end" | "top" | "bottom";
  size?: keyof typeof sheetSizes;
  showCloseButton?: boolean;
  /**
   * It replaces a panel that has been sliding in for this long: the
   * slide-in carries on from there instead of starting over.
   */
  resumeMs?: number;
}) {
  const resume = { "--sheet-resume": `-${resumeMs}ms` } as React.CSSProperties;
  return (
    <SheetPortal>
      <SheetOverlay data-resumed={resumeMs > 0} style={resume} />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        data-resumed={resumeMs > 0}
        className={cn(
          "fixed z-50 flex flex-col gap-4 bg-background shadow-lg transition ease-in-out data-[state=open]:[--tw-animation-delay:var(--sheet-resume,0ms)] data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:animate-in data-[state=open]:duration-500",
          side === "end" &&
            cn(
              "inset-y-0 end-0 h-full w-full border-s data-[state=closed]:slide-out-to-end data-[state=open]:slide-in-from-end",
              sheetSizes[size],
            ),
          side === "start" &&
            cn(
              "inset-y-0 start-0 h-full w-full border-e data-[state=closed]:slide-out-to-start data-[state=open]:slide-in-from-start",
              sheetSizes[size],
            ),
          side === "top" &&
            "inset-x-0 top-0 h-auto border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
          side === "bottom" &&
            "inset-x-0 bottom-0 h-auto border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
          className,
        )}
        style={{ ...resume, ...style }}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close className="absolute end-4 top-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-secondary">
            <XIcon className="size-4" />
            <span className="sr-only">إغلاق</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("font-semibold text-foreground", className)}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

type SheetPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  /** Buttons pinned to the bottom (save/cancel). */
  footer?: React.ReactNode;
  size?: keyof typeof sheetSizes;
  children: React.ReactNode;
};

/*
 * A screen often shows a panel with a skeleton while its data loads and then
 * a *different* component with the real form. React cannot keep the panel
 * between two component types, so the first one unmounts and the second one
 * mounts: left alone, the panel would slide in, vanish and slide in again.
 * Within one commit, an unmounting panel's cleanup runs before the next
 * panel's layout effect, so the newcomer learns how long its predecessor had
 * been on screen and carries the slide-in on from there.
 */
let closedPanelAgeMs: number | null = null;

/**
 * A side panel for forms and details: header, scrolling body, optional
 * footer. Full screen on phones. Replaces the old Modal. A panel that
 * replaces another one in the same render (loading → loaded) does not slide
 * in a second time.
 */
function SheetPanel({
  open,
  onOpenChange,
  title,
  description,
  footer,
  size = "lg",
  children,
}: SheetPanelProps) {
  // Which forms inside this panel have unsaved edits (not the whole app).
  const dirtyIds = React.useRef(new Set<string>());
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [resumeMs, setResumeMs] = React.useState(0);
  // StrictMode (development) runs cleanup and setup once more on this very
  // instance: that is not another panel closing.
  const ownCleanup = React.useRef(false);
  React.useLayoutEffect(() => {
    const shownAt = performance.now();
    if (closedPanelAgeMs !== null && !ownCleanup.current)
      setResumeMs(Math.max(1, Math.round(closedPanelAgeMs)));
    ownCleanup.current = false;
    return () => {
      ownCleanup.current = true;
      closedPanelAgeMs = performance.now() - shownAt;
      queueMicrotask(() => {
        closedPanelAgeMs = null;
      });
    };
  }, []);
  const scope = React.useMemo<UnsavedScope>(
    () => ({
      setDirty: (id, dirty) => {
        if (dirty) dirtyIds.current.add(id);
        else dirtyIds.current.delete(id);
      },
    }),
    [],
  );

  // Esc, outside click, the X button and in-panel cancel buttons all land here.
  const requestClose = React.useCallback(() => {
    if (dirtyIds.current.size > 0) setConfirmOpen(true);
    else onOpenChange(false);
  }, [onOpenChange]);

  return (
    <UnsavedScopeContext.Provider value={scope}>
      <SheetCloseContext.Provider value={requestClose}>
        <Sheet
          open={open}
          onOpenChange={(next) => (next ? onOpenChange(true) : requestClose())}
        >
          <SheetContent size={size} className="gap-0" resumeMs={resumeMs}>
            <SheetHeader className="border-b px-6 py-5 pe-12">
              <SheetTitle className="text-title">{title}</SheetTitle>
              {description ? (
                <SheetDescription>{description}</SheetDescription>
              ) : (
                <SheetDescription className="sr-only">{title}</SheetDescription>
              )}
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
            {footer && (
              <SheetFooter className="flex-row justify-end gap-2 border-t bg-muted/40 px-6 py-4">
                {footer}
              </SheetFooter>
            )}
          </SheetContent>
        </Sheet>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="تجاهل التعديلات؟"
          description="لديك تعديلات لم تُحفظ بعد. إن أغلقت اللوحة الآن ستضيع."
          confirmLabel="تجاهل التعديلات"
          cancelLabel="متابعة التعديل"
          tone="destructive"
          onConfirm={() => {
            dirtyIds.current.clear();
            onOpenChange(false);
          }}
        />
      </SheetCloseContext.Provider>
    </UnsavedScopeContext.Provider>
  );
}

const SheetCloseContext = React.createContext<(() => void) | null>(null);

/**
 * Close the surrounding SheetPanel the same way the X button does: asks
 * first when a form inside has unsaved edits. For cancel buttons.
 */
export function useRequestSheetClose(): () => void {
  const close = React.useContext(SheetCloseContext);
  if (!close)
    throw new Error("useRequestSheetClose must be used inside SheetPanel");
  return close;
}

export {
  Sheet,
  SheetPanel,
  type SheetPanelProps,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
