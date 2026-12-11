import { useEffect, useRef, type ReactNode } from "react";

export const START_CHARGE_ACTIONBAR_HEIGHT_PROPERTY =
  "--evgreen-start-charge-actionbar-height";

type ViewportMetrics = Pick<VisualViewport, "height" | "offsetTop">;

/** Invalid/missing viewport metrics retain the normal bottom: 0 fallback. */
export function calculateStartChargeBottomInset(
  innerHeight: number,
  viewport?: ViewportMetrics | null,
): number {
  if (
    !viewport ||
    !Number.isFinite(innerHeight) ||
    innerHeight < 0 ||
    !Number.isFinite(viewport.height) ||
    viewport.height <= 0 ||
    !Number.isFinite(viewport.offsetTop)
  ) {
    return 0;
  }

  const inset = innerHeight - viewport.height - viewport.offsetTop;
  return Number.isFinite(inset) ? Math.max(0, inset) : 0;
}

/** The occupied region includes both the footer and its keyboard/viewport gap. */
export function calculateStartChargeActionBarExtent(
  footerHeight: number,
  bottomInset: number,
): number {
  const height = Number.isFinite(footerHeight) ? Math.max(0, footerHeight) : 0;
  const inset = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : 0;
  return Math.min(Number.MAX_VALUE, height + inset);
}

export type CSSPropertySnapshot = Readonly<{
  value: string;
  priority: string;
}>;

export function captureCSSProperty(
  style: CSSStyleDeclaration,
  property: string,
): CSSPropertySnapshot {
  return {
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property),
  };
}

export function restoreCSSProperty(
  style: CSSStyleDeclaration,
  property: string,
  snapshot: CSSPropertySnapshot,
): void {
  if (snapshot.value === "") {
    style.removeProperty(property);
  } else {
    style.setProperty(property, snapshot.value, snapshot.priority);
  }
}

export function StartChargeActionBar({ children }: { children: ReactNode }) {
  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;

    const rootStyle = document.documentElement.style;
    const previousHeight = captureCSSProperty(
      rootStyle,
      START_CHARGE_ACTIONBAR_HEIGHT_PROPERTY,
    );
    const previousBottom = captureCSSProperty(footer.style, "bottom");
    const viewport = window.visualViewport;
    let frame: number | null = null;
    let mounted = true;

    const measure = () => {
      if (!mounted) return;
      const bottomInset = calculateStartChargeBottomInset(
        window.innerHeight,
        viewport,
      );
      footer.style.bottom = `${bottomInset}px`;
      const extent = calculateStartChargeActionBarExtent(
        footer.getBoundingClientRect().height,
        bottomInset,
      );
      rootStyle.setProperty(START_CHARGE_ACTIONBAR_HEIGHT_PROPERTY, `${extent}px`);
    };

    const scheduleMeasure = () => {
      if (!mounted || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    };

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleMeasure)
        : null;
    observer?.observe(footer, { box: "border-box" });
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, { passive: true });
    viewport?.addEventListener("resize", scheduleMeasure);
    viewport?.addEventListener("scroll", scheduleMeasure, { passive: true });
    measure();

    return () => {
      mounted = false;
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
        frame = null;
      }
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure);
      viewport?.removeEventListener("resize", scheduleMeasure);
      viewport?.removeEventListener("scroll", scheduleMeasure);
      restoreCSSProperty(rootStyle, START_CHARGE_ACTIONBAR_HEIGHT_PROPERTY, previousHeight);
      restoreCSSProperty(footer.style, "bottom", previousBottom);
    };
  }, []);

  return (
    <footer
      ref={footerRef}
      data-start-charge-actionbar=""
      className="fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 px-3 pt-3 backdrop-blur [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto grid w-full min-w-0 max-w-2xl grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3 [&_button]:min-h-13 [&_button]:w-full [&_button]:min-w-0 [&_button]:text-base">
        {children}
      </div>
    </footer>
  );
}
