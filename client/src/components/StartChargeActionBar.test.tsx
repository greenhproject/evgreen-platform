import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  enabled: false,
  footer: null as HTMLElement | null,
  effect: undefined as (() => void | (() => void)) | undefined,
}));

// SSR uses real React hooks. Lifecycle tests explicitly capture the component's
// effect/ref with DOM mocks; they do not claim a real browser or React DOM mount.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useRef: (initial: unknown) =>
      hooks.enabled ? { current: hooks.footer } : actual.useRef(initial),
    useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
      if (hooks.enabled) hooks.effect = effect;
      else actual.useEffect(effect, deps);
    },
  };
});

import {
  START_CHARGE_ACTIONBAR_HEIGHT_PROPERTY as HEIGHT_PROPERTY,
  StartChargeActionBar,
  calculateStartChargeActionBarExtent,
  calculateStartChargeBottomInset,
  captureCSSProperty,
  restoreCSSProperty,
} from "./StartChargeActionBar";

function createStyle() {
  const properties = new Map<string, { value: string; priority: string }>();
  const style = {
    getPropertyValue: vi.fn((name: string) => properties.get(name)?.value ?? ""),
    getPropertyPriority: vi.fn((name: string) => properties.get(name)?.priority ?? ""),
    setProperty: vi.fn((name: string, value: string, priority = "") => {
      properties.set(name, { value, priority });
    }),
    removeProperty: vi.fn((name: string) => {
      const previous = properties.get(name)?.value ?? "";
      properties.delete(name);
      return previous;
    }),
    get bottom() { return properties.get("bottom")?.value ?? ""; },
    set bottom(value: string) { properties.set("bottom", { value, priority: "" }); },
  };
  return style as typeof style & CSSStyleDeclaration;
}

function eventTarget() {
  const target = new EventTarget();
  const addEventListener = vi.spyOn(target, "addEventListener");
  const removeEventListener = vi.spyOn(target, "removeEventListener");
  return { target, addEventListener, removeEventListener };
}

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  hooks.enabled = false;
  hooks.footer = null;
  hooks.effect = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mountEffect(options: {
  height?: number;
  innerHeight?: number;
  viewport?: { height: number; offsetTop: number } | null;
  resizeObserver?: boolean;
  previousHeight?: { value: string; priority: string };
  previousBottom?: { value: string; priority: string };
} = {}) {
  const rootStyle = createStyle();
  const footerStyle = createStyle();
  rootStyle.setProperty("--unrelated", "keep", "important");
  if (options.previousHeight) {
    rootStyle.setProperty(HEIGHT_PROPERTY, options.previousHeight.value, options.previousHeight.priority);
  }
  if (options.previousBottom) {
    footerStyle.setProperty("bottom", options.previousBottom.value, options.previousBottom.priority);
  }
  const rect = { height: options.height ?? 88 };
  const footer = {
    style: footerStyle,
    getBoundingClientRect: vi.fn(() => rect),
  } as unknown as HTMLElement;
  const windowEvents = eventTarget();
  const viewportEvents = eventTarget();
  const viewport = options.viewport
    ? Object.assign(viewportEvents.target, options.viewport)
    : options.viewport;
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const allFrames: FrameRequestCallback[] = [];
  const windowMock = Object.assign(windowEvents.target, {
    innerHeight: options.innerHeight ?? 800,
    visualViewport: viewport,
    requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      allFrames.push(callback);
      return id;
    }),
    cancelAnimationFrame: vi.fn((id: number) => { frames.delete(id); }),
  });
  const observers: { callback: () => void; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  class MockResizeObserver {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor(public callback: () => void) { observers.push(this); }
  }
  vi.stubGlobal("window", windowMock);
  vi.stubGlobal("document", { documentElement: { style: rootStyle } });
  vi.stubGlobal("ResizeObserver", options.resizeObserver === false ? undefined : MockResizeObserver);
  hooks.enabled = true;
  hooks.footer = footer;
  hooks.effect = undefined;
  const element = StartChargeActionBar({ children: <><button>Atrás</button><button>Iniciar Carga</button></> });
  expect(element.type).toBe("footer");
  expect(hooks.effect).toBeTypeOf("function");
  const teardown = hooks.effect!();
  expect(teardown).toBeTypeOf("function");
  cleanup = teardown as () => void;
  const unmount = () => { cleanup?.(); cleanup = undefined; };
  const flush = () => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(0));
  };
  return {
    rootStyle, footerStyle, footer, rect, viewport, windowMock,
    windowEvents, viewportEvents, observers, frames, allFrames, flush, unmount,
  };
}

describe("calculateStartChargeBottomInset", () => {
  it.each([
    { name: "sin visualViewport", innerHeight: 800, viewport: undefined, expected: 0 },
    { name: "viewport nulo", innerHeight: 800, viewport: null, expected: 0 },
    { name: "teclado abierto", innerHeight: 800, viewport: { height: 480, offsetTop: 0 }, expected: 320 },
    { name: "pan del viewport", innerHeight: 800, viewport: { height: 480, offsetTop: 100 }, expected: 220 },
    { name: "precisión fraccional", innerHeight: 800.5, viewport: { height: 480.25, offsetTop: 18.125 }, expected: 302.125 },
    { name: "viewport más grande", innerHeight: 800, viewport: { height: 900, offsetTop: 0 }, expected: 0 },
    { name: "pan fuera de altura", innerHeight: 800, viewport: { height: 480, offsetTop: 400 }, expected: 0 },
    { name: "offset negativo finito mantiene fórmula", innerHeight: 800, viewport: { height: 480, offsetTop: -20 }, expected: 340 },
  ])("$name", ({ innerHeight, viewport, expected }) => {
    expect(calculateStartChargeBottomInset(innerHeight, viewport)).toBe(expected);
  });

  it.each([NaN, Infinity, -Infinity, -1])("rechaza innerHeight inválido %s", (innerHeight) => {
    expect(calculateStartChargeBottomInset(innerHeight, { height: 480, offsetTop: 0 })).toBe(0);
  });
  it.each([NaN, Infinity, -Infinity, 0, -1])("rechaza altura VV inválida %s", (height) => {
    expect(calculateStartChargeBottomInset(800, { height, offsetTop: 0 })).toBe(0);
  });
  it.each([NaN, Infinity, -Infinity])("rechaza offset VV inválido %s", (offsetTop) => {
    expect(calculateStartChargeBottomInset(800, { height: 480, offsetTop })).toBe(0);
  });
  it("no devuelve Infinity ante overflow de métricas finitas", () => {
    expect(calculateStartChargeBottomInset(Number.MAX_VALUE, { height: 1, offsetTop: -Number.MAX_VALUE })).toBe(0);
  });
});

describe("calculateStartChargeActionBarExtent", () => {
  it.each([
    [88, 320, 408], [88.5, 18.25, 106.75], [0, 0, 0],
    [-1, 20, 20], [88, -1, 88], [NaN, 20, 20], [Infinity, 20, 20],
    [-Infinity, 20, 20], [88, NaN, 88], [88, Infinity, 88], [88, -Infinity, 88],
    [Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE],
  ])("normaliza altura %s e inset %s a %s finito", (height, inset, expected) => {
    const extent = calculateStartChargeActionBarExtent(height, inset);
    expect(extent).toBe(expected);
    expect(Number.isFinite(extent)).toBe(true);
    expect(extent).toBeGreaterThanOrEqual(0);
  });
});

describe("captureCSSProperty / restoreCSSProperty", () => {
  it.each(["", "important"])("restaura el valor exacto con prioridad %s", (priority) => {
    const style = createStyle();
    style.setProperty(HEIGHT_PROPERTY, "calc(1px + 2rem)", priority);
    const snapshot = captureCSSProperty(style, HEIGHT_PROPERTY);
    expect(snapshot).toEqual({ value: "calc(1px + 2rem)", priority });
    style.setProperty(HEIGHT_PROPERTY, "408px");
    expect(snapshot.value).toBe("calc(1px + 2rem)");
    restoreCSSProperty(style, HEIGHT_PROPERTY, snapshot);
    expect(style.getPropertyValue(HEIGHT_PROPERTY)).toBe(snapshot.value);
    expect(style.getPropertyPriority(HEIGHT_PROPERTY)).toBe(priority);
  });
  it("elimina una propiedad originalmente ausente y no toca otras", () => {
    const style = createStyle();
    style.setProperty("--unrelated", "keep", "important");
    const snapshot = captureCSSProperty(style, HEIGHT_PROPERTY);
    expect(snapshot).toEqual({ value: "", priority: "" });
    style.setProperty(HEIGHT_PROPERTY, "88px");
    restoreCSSProperty(style, HEIGHT_PROPERTY, snapshot);
    expect(style.removeProperty).toHaveBeenCalledWith(HEIGHT_PROPERTY);
    expect(style.getPropertyValue(HEIGHT_PROPERTY)).toBe("");
    expect(style.getPropertyValue("--unrelated")).toBe("keep");
    expect(style.getPropertyPriority("--unrelated")).toBe("important");
  });
});

describe("StartChargeActionBar — SSR / contrato visual declarado", () => {
  it("renderiza sin window/document, no publica estilos globales y conserva acciones", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    const html = renderToStaticMarkup(
      <StartChargeActionBar><button>Atrás</button><button disabled>Iniciar Carga</button></StartChargeActionBar>,
    );
    expect(html).toContain('<footer data-start-charge-actionbar=""');
    expect(html).toContain("Atrás");
    expect(html).toContain('<button disabled="">Iniciar Carga</button>');
    expect(html).not.toContain(HEIGHT_PROPERTY);
    expect(html).not.toContain("style=");
    const tags = html.match(/<[a-z][^>]*>/g)!;
    const footerTokens = tags[0].match(/class="([^"]+)"/)![1].split(/\s+/);
    const gridTokens = tags[1].match(/class="([^"]+)"/)![1].replaceAll("&amp;", "&").split(/\s+/);
    expect(footerTokens).toEqual(expect.arrayContaining([
      "fixed", "bottom-0", "inset-x-0", "z-30", "border-t", "bg-background/95", "backdrop-blur", "pt-3",
      "[padding-left:max(0.75rem,env(safe-area-inset-left))]",
      "[padding-right:max(0.75rem,env(safe-area-inset-right))]",
      "[padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]",
    ]));
    expect(gridTokens).toEqual(expect.arrayContaining([
      "mx-auto", "max-w-2xl", "grid", "grid-cols-[minmax(0,1fr)_minmax(0,2fr)]", "gap-3",
      "[&_button]:min-h-13", "[&_button]:w-full", "[&_button]:min-w-0", "[&_button]:text-base",
    ]));
  });
});

describe("StartChargeActionBar — efecto montado con DOM simulado", () => {
  it("publica altura real + inset al montar y observa el footer", () => {
    const env = mountEffect({ height: 88.5, viewport: { height: 480, offsetTop: 100 } });
    expect(env.footerStyle.bottom).toBe("220px");
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("308.5px");
    expect(env.observers).toHaveLength(1);
    expect(env.observers[0].observe).toHaveBeenCalledWith(env.footer, { box: "border-box" });
    expect(env.windowEvents.addEventListener).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(env.viewportEvents.addEventListener).toHaveBeenCalledWith("scroll", expect.any(Function), { passive: true });
  });

  it("agrupa ResizeObserver y resize/scroll de window/VV en un único RAF", () => {
    const env = mountEffect({ viewport: { height: 480, offsetTop: 0 } });
    env.rect.height = 104;
    env.viewport!.height = 450;
    env.viewport!.offsetTop = 20;
    env.windowMock.innerHeight = 820;
    env.observers[0].callback();
    env.windowMock.dispatchEvent(new Event("resize"));
    env.windowMock.dispatchEvent(new Event("scroll"));
    env.viewport!.dispatchEvent(new Event("resize"));
    env.viewport!.dispatchEvent(new Event("scroll"));
    expect(env.windowMock.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(env.footer.getBoundingClientRect).toHaveBeenCalledTimes(1);
    env.flush();
    expect(env.footerStyle.bottom).toBe("350px");
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("454px");
    expect(env.footer.getBoundingClientRect).toHaveBeenCalledTimes(2);
    env.viewport!.height = 820;
    env.viewport!.offsetTop = 0;
    env.viewport!.dispatchEvent(new Event("resize"));
    env.flush();
    expect(env.footerStyle.bottom).toBe("0px");
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("104px");
    expect(env.windowMock.requestAnimationFrame).toHaveBeenCalledTimes(2);
  });

  it("sin VV ni ResizeObserver mantiene bottom cero y responde a resize de window", () => {
    const env = mountEffect({ viewport: null, resizeObserver: false });
    expect(env.observers).toHaveLength(0);
    expect(env.footerStyle.bottom).toBe("0px");
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("88px");
    env.rect.height = 120;
    env.windowMock.dispatchEvent(new Event("resize"));
    env.flush();
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("120px");
    env.unmount();
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("");
    expect(env.footerStyle.getPropertyValue("bottom")).toBe("");
  });

  it("métricas inválidas nunca publican NaN, Infinity o alturas negativas", () => {
    const env = mountEffect({ height: NaN, viewport: { height: 0, offsetTop: Infinity } });
    expect(env.footerStyle.bottom).toBe("0px");
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("0px");
    env.rect.height = -50;
    env.viewport!.height = 400;
    env.viewport!.offsetTop = 0;
    env.observers[0].callback();
    env.flush();
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("400px");
  });

  it.each(["", "important"])("limpia observador, listeners y RAF, restaura valor/prioridad %s y bloquea callbacks tardíos", (priority) => {
    const env = mountEffect({
      viewport: { height: 480, offsetTop: 0 },
      previousHeight: { value: "calc(2rem + 1px)", priority },
      previousBottom: { value: "7px", priority: "important" },
    });
    env.windowMock.dispatchEvent(new Event("resize"));
    const [frameId] = env.frames.keys();
    const staleFrame = env.allFrames[0];
    const staleListener = env.windowEvents.addEventListener.mock.calls[0][1] as () => void;
    env.unmount();
    expect(env.windowMock.cancelAnimationFrame).toHaveBeenCalledWith(frameId);
    expect(env.frames.size).toBe(0);
    expect(env.observers[0].disconnect).toHaveBeenCalledOnce();
    for (const events of [env.windowEvents, env.viewportEvents]) {
      expect(events.removeEventListener).toHaveBeenCalledTimes(2);
      for (const [type, listener] of events.addEventListener.mock.calls) {
        expect(events.removeEventListener).toHaveBeenCalledWith(type, listener);
      }
    }
    expect(env.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("calc(2rem + 1px)");
    expect(env.rootStyle.getPropertyPriority(HEIGHT_PROPERTY)).toBe(priority);
    expect(env.footerStyle.getPropertyValue("bottom")).toBe("7px");
    expect(env.footerStyle.getPropertyPriority("bottom")).toBe("important");
    expect(env.rootStyle.getPropertyValue("--unrelated")).toBe("keep");
    const writes = env.rootStyle.setProperty.mock.calls.length;
    const scheduled = env.windowMock.requestAnimationFrame.mock.calls.length;
    env.observers[0].callback();
    staleListener();
    staleFrame(0);
    env.windowMock.dispatchEvent(new Event("resize"));
    env.viewport!.dispatchEvent(new Event("scroll"));
    expect(env.rootStyle.setProperty).toHaveBeenCalledTimes(writes);
    expect(env.windowMock.requestAnimationFrame).toHaveBeenCalledTimes(scheduled);
    expect(env.footerStyle.bottom).toBe("7px");
  });

  it("un ciclo montar/desmontar/remontar restaura siempre la propiedad originalmente ausente", () => {
    const first = mountEffect();
    first.unmount();
    expect(first.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("");
    const remountCleanup = hooks.effect!();
    expect(remountCleanup).toBeTypeOf("function");
    cleanup = remountCleanup as () => void;
    expect(first.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("88px");
    first.unmount();
    expect(first.rootStyle.getPropertyValue(HEIGHT_PROPERTY)).toBe("");
    expect(first.footerStyle.bottom).toBe("");
    expect(first.observers).toHaveLength(2);
    expect(first.observers.every((observer) => observer.disconnect.mock.calls.length === 1)).toBe(true);
  });

  it("ref nulo no inicia medición, listeners ni publicación", () => {
    const rootStyle = createStyle();
    vi.stubGlobal("document", { documentElement: { style: rootStyle } });
    hooks.enabled = true;
    hooks.footer = null;
    StartChargeActionBar({ children: null });
    expect(hooks.effect!()).toBeUndefined();
    expect(rootStyle.setProperty).not.toHaveBeenCalled();
  });
});

describe("sintaxis TypeScript/TSX aislada", () => {
  it.each(["StartChargeActionBar.tsx", "StartChargeActionBar.test.tsx"])("transpileModule sin diagnósticos: %s", (filename) => {
    const source = readFileSync(new URL(filename, import.meta.url), "utf8");
    const result = ts.transpileModule(source, {
      fileName: filename,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
    });
    expect(result.diagnostics ?? []).toEqual([]);
  });
});
