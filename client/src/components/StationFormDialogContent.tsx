import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function getStationDialogViewportStyle(viewport: { height: number; offsetTop: number } | null): CSSProperties {
  if (!viewport || !Number.isFinite(viewport.height) || viewport.height <= 0) return {};
  return {
    "--station-dialog-height": `${viewport.height}px`,
    "--station-dialog-top": `${Number.isFinite(viewport.offsetTop) ? Math.max(0, viewport.offsetTop) : 0}px`,
  } as CSSProperties;
}

/** Limita el formulario al área visible, incluso cuando aparece el teclado virtual. */
export function StationFormDialogContent({ open, title, description, children, actions, disableClose = false }: {
  open: boolean;
  title: string;
  description: string;
  children: ReactNode;
  actions: ReactNode;
  disableClose?: boolean;
}) {
  const [viewport, setViewport] = useState<{ height: number; offsetTop: number } | null>(null);
  useEffect(() => {
    if (!open || typeof window === "undefined" || !window.visualViewport) return;
    const visualViewport = window.visualViewport;
    let frame: number | null = null;
    const sync = () => {
      frame = null;
      setViewport({ height: visualViewport.height, offsetTop: visualViewport.offsetTop });
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(sync);
    };
    sync();
    visualViewport.addEventListener("resize", schedule);
    visualViewport.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      visualViewport.removeEventListener("resize", schedule);
      visualViewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [open]);

  return (
    <DialogContent
      showCloseButton={false}
      style={getStationDialogViewportStyle(viewport)}
      data-station-form-dialog
      className="!fixed !left-0 !top-[var(--station-dialog-top,0px)] !flex !h-[var(--station-dialog-height,100dvh)] !max-h-none !w-full !max-w-full !translate-x-0 !translate-y-0 !flex-col !gap-0 !overflow-hidden !rounded-none !border-0 !p-0 sm:!left-1/2 sm:!top-[calc(var(--station-dialog-top,0px)+var(--station-dialog-height,100dvh)/2)] sm:!h-[calc(var(--station-dialog-height,100dvh)-2rem)] sm:!max-h-[900px] sm:!w-[calc(100vw-2rem)] sm:!max-w-4xl sm:!translate-x-[-50%] sm:!translate-y-[-50%] sm:!rounded-2xl sm:!border lg:!max-w-5xl"
    >
      <DialogHeader className="shrink-0 border-b bg-background px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] text-left sm:px-6 sm:pt-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <DialogTitle className="break-words text-xl leading-tight">{title}</DialogTitle>
            <DialogDescription className="mt-1 line-clamp-2 break-words text-sm" title={description}>{description}</DialogDescription>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" disabled={disableClose} className="h-11 w-11 shrink-0" aria-label="Cerrar formulario de estación">
              <X className="h-5 w-5" />
            </Button>
          </DialogClose>
        </div>
      </DialogHeader>
      <div
        data-station-form-body
        className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-5 [scroll-padding-block:1rem] sm:px-6 [&_div]:min-w-0 [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:text-base sm:[&_input]:text-sm [&_textarea]:min-h-24 [&_textarea]:text-base sm:[&_textarea]:text-sm [&_select]:min-h-11 [&_select]:min-w-0 [&_select]:max-w-full [&_select]:text-base sm:[&_select]:text-sm [&_[data-slot=select-trigger]]:min-h-11 [&_[data-slot=select-trigger]]:min-w-0 [&_[data-slot=select-trigger]]:w-full [&_[data-slot=select-trigger]]:max-w-full [&_[data-slot=select-trigger]]:text-base sm:[&_[data-slot=select-trigger]]:text-sm [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate [&_p]:break-words"
      >
        {children}
      </div>
      <div
        data-station-form-actions
        className="grid shrink-0 grid-cols-2 gap-2 border-t bg-background px-4 pt-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))] sm:flex sm:justify-end sm:gap-3 sm:px-6 [&_button]:min-h-11 [&_button]:w-full sm:[&_button]:w-auto"
      >
        {actions}
      </div>
    </DialogContent>
  );
}
