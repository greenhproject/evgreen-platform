import { readFileSync } from "node:fs";
import { Children, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dialogMock = vi.hoisted(() => ({ content: vi.fn() }));

// Only replace Radix's portal/context wrappers. React hooks, Button and icons
// remain real. This mock does not model visibility, focus, closing or scrolling.
vi.mock("@/components/ui/dialog", async () => {
  const { cloneElement, createElement } = await import("react");
  return {
    DialogContent: ({ children, showCloseButton, ...props }: {
      children?: ReactNode;
      showCloseButton?: boolean;
      [key: string]: unknown;
    }) => {
      dialogMock.content({ children, showCloseButton, ...props });
      return createElement("div", { ...props, "data-mock-dialog-content": "" }, children);
    },
    DialogHeader: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement("div", { ...props, "data-mock-dialog-header": "" }, children),
    DialogTitle: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement("h2", props, children),
    DialogDescription: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement("p", props, children),
    DialogClose: ({ children, asChild }: { children: ReactElement; asChild?: boolean }) =>
      asChild
        ? cloneElement(children, { "data-mock-dialog-close": "" } as Record<string, string>)
        : createElement("button", { "data-mock-dialog-close": "" }, children),
  };
});

import { Button } from "@/components/ui/button";
import { getStationDialogViewportStyle, StationFormDialogContent } from "./StationFormDialogContent";

type Viewport = Parameters<typeof getStationDialogViewportStyle>[0];
type RegionProps = {
  className?: string;
  children?: ReactNode;
  [key: string]: unknown;
};

const title = "Estación de carga Centro Comercial Avenida de las Américas";
const description = 'Nombre completo muy largo de estación & ubicación "principal", sin recortar su contenido accesible';

function renderDialog(open = true, disableClose = false) {
  const html = renderToStaticMarkup(
    <StationFormDialogContent open={open} disableClose={disableClose} title={title} description={description} actions={
      <>
        <Button variant="outline">Cancelar</Button>
        <Button>Guardar estación</Button>
      </>
    }>
      <div data-test-form="">
        <label htmlFor="station-name">Nombre de estación</label>
        <input id="station-name" defaultValue="Centro Comercial" />
        <textarea defaultValue="Descripción del formulario" />
        <select defaultValue="CO"><option value="CO">Colombia</option></select>
        <button data-slot="select-trigger"><span data-slot="select-value">Conector</span></button>
      </div>
    </StationFormDialogContent>,
  );
  const content = dialogMock.content.mock.calls.at(-1)![0] as RegionProps & {
    style: CSSProperties;
    showCloseButton: boolean;
  };
  const regions = Children.toArray(content.children);
  expect(regions).toHaveLength(3);
  expect(regions.every(isValidElement)).toBe(true);
  const [header, body, actions] = regions as ReactElement<RegionProps>[];
  return { html, content, header, body, actions };
}

// Inspect only emitted attributes/tokens, not computed CSS or browser geometry.
function openingTag(html: string, marker: string) {
  const tag = html.match(/<[a-z][^>]*>/g)?.find((candidate) => candidate.includes(marker));
  expect(tag, `opening tag containing ${marker}`).toBeDefined();
  return tag!;
}

function classTokens(html: string, marker: string) {
  const className = openingTag(html, marker).match(/\bclass="([^"]*)"/)?.[1];
  expect(className, `classes on ${marker}`).toBeDefined();
  return className!.replaceAll("&amp;", "&").split(/\s+/);
}

function escapedText(text: string) {
  return renderToStaticMarkup(<span>{text}</span>).slice("<span>".length, -"</span>".length);
}

beforeEach(() => { vi.clearAllMocks(); });

describe("getStationDialogViewportStyle", () => {
  const cases: { name: string; inputs: Viewport[]; expected: CSSProperties }[] = [
    { name: "null conserva los fallbacks CSS", inputs: [null], expected: {} },
    {
      name: "altura válida y offset positivo conservan precisión en píxeles",
      inputs: [{ height: 623.5, offsetTop: 18.25 }],
      expected: { "--station-dialog-height": "623.5px", "--station-dialog-top": "18.25px" } as CSSProperties,
    },
    { name: "altura NaN no genera variables", inputs: [{ height: NaN, offsetTop: 10 }], expected: {} },
    {
      name: "alturas infinitas no generan variables",
      inputs: [{ height: Infinity, offsetTop: 10 }, { height: -Infinity, offsetTop: 10 }],
      expected: {},
    },
    {
      name: "altura cero o negativa no genera variables",
      inputs: [{ height: 0, offsetTop: 10 }, { height: -1, offsetTop: 10 }],
      expected: {},
    },
    {
      name: "offset negativo se normaliza a cero sin alterar altura",
      inputs: [{ height: 480, offsetTop: -32 }],
      expected: { "--station-dialog-height": "480px", "--station-dialog-top": "0px" } as CSSProperties,
    },
    {
      name: "offset cero, NaN o infinito se normaliza a cero",
      inputs: [0, NaN, Infinity, -Infinity].map((offsetTop) => ({ height: 480, offsetTop })),
      expected: { "--station-dialog-height": "480px", "--station-dialog-top": "0px" } as CSSProperties,
    },
  ];

  it.each(cases)("$name", ({ inputs, expected }) => {
    for (const input of inputs) {
      expect(getStationDialogViewportStyle(input)).toEqual(expected);
    }
  });
});

describe("StationFormDialogContent — contrato SSR y clases declaradas", () => {
  it("separa cabecera, cuerpo y acciones como tres hermanos ordenados", () => {
    const { html, header, body, actions } = renderDialog();
    expect(body.type).toBe("div");
    expect(actions.type).toBe("div");
    expect(body.props).toHaveProperty("data-station-form-body");
    expect(actions.props).toHaveProperty("data-station-form-actions");
    const headerHtml = renderToStaticMarkup(header);
    const bodyHtml = renderToStaticMarkup(body);
    const actionsHtml = renderToStaticMarkup(actions);
    expect(headerHtml).toContain("data-mock-dialog-header");
    expect(headerHtml).not.toContain("data-test-form");
    expect(bodyHtml).toContain("data-test-form");
    expect(bodyHtml).not.toContain("Guardar estación");
    expect(actionsHtml).toContain("Cancelar");
    expect(actionsHtml).toContain("Guardar estación");
    expect(actionsHtml).not.toContain("data-test-form");
    expect(html).toContain(`${headerHtml}${bodyHtml}${actionsHtml}`);
  });

  it("declara scroll vertical sólo en el cuerpo flexible y mantiene extremos shrink-0", () => {
    const { html } = renderDialog();
    const body = classTokens(html, "data-station-form-body");
    const header = classTokens(html, "data-mock-dialog-header");
    const actions = classTokens(html, "data-station-form-actions");
    const content = classTokens(html, "data-mock-dialog-content");
    expect(body).toEqual(expect.arrayContaining([
      "flex-1", "min-h-0", "min-w-0", "overflow-y-auto", "overflow-x-hidden", "overscroll-contain",
    ]));
    for (const fixedRegion of [header, actions]) {
      expect(fixedRegion).toContain("shrink-0");
      expect(fixedRegion).not.toContain("flex-1");
      expect(fixedRegion.some((token) => token.includes("overflow-y-auto"))).toBe(false);
    }
    expect(content).toEqual(expect.arrayContaining(["!flex", "!flex-col", "!overflow-hidden"]));
    expect(content.some((token) => token.includes("overflow-y-auto"))).toBe(false);
    expect(html.match(/\boverflow-y-auto\b/g)).toHaveLength(1);
  });

  it("declara dos columnas móviles para acciones, safe-area inferior y botones de tamaño táctil", () => {
    const { html } = renderDialog();
    expect(classTokens(html, "data-station-form-actions")).toEqual(expect.arrayContaining([
      "grid", "grid-cols-2", "shrink-0", "sm:flex", "sm:justify-end",
      "[padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]",
      "[&_button]:min-h-11", "[&_button]:w-full", "sm:[&_button]:w-auto",
    ]));
  });

  it("usa Button real para cerrar con nombre accesible y clases h-11/w-11 (44px nominales)", () => {
    const { html, content } = renderDialog();
    expect(content.showCloseButton).toBe(false);
    const close = openingTag(html, "data-mock-dialog-close");
    expect(close).toMatch(/^<button\b/);
    expect(close).toContain('data-slot="button"');
    expect(close).toContain('aria-label="Cerrar formulario de estación"');
    expect(classTokens(html, "data-mock-dialog-close")).toEqual(expect.arrayContaining(["h-11", "w-11", "shrink-0"]));
    expect(html.match(/aria-label="Cerrar formulario de estación"/g)).toHaveLength(1);
  });

  it("conserva título/nombre completo y descripción escapada con title y break-words", () => {
    const { header } = renderDialog();
    const html = renderToStaticMarkup(header);
    expect(html).toContain(escapedText(title));
    expect(html).toContain(escapedText(description));
    expect(openingTag(html, "<p")).toContain(`title="${escapedText(description)}"`);
    expect(classTokens(html, "<h2")).toContain("break-words");
    expect(classTokens(html, "<p")).toEqual(expect.arrayContaining(["break-words", "line-clamp-2"]));
    expect(classTokens(html, "<h2")).not.toContain("truncate");
  });

  it("declara text-base y objetivos táctiles mínimos en inputs/selects y select-trigger", () => {
    const { html } = renderDialog();
    expect(classTokens(html, "data-station-form-body")).toEqual(expect.arrayContaining([
      "[&_input]:min-h-11", "[&_input]:min-w-0", "[&_input]:max-w-full", "[&_input]:text-base", "sm:[&_input]:text-sm",
      "[&_textarea]:min-h-24", "[&_textarea]:text-base", "sm:[&_textarea]:text-sm",
      "[&_select]:min-h-11", "[&_select]:min-w-0", "[&_select]:max-w-full", "[&_select]:text-base", "sm:[&_select]:text-sm",
      "[&_[data-slot=select-trigger]]:min-h-11", "[&_[data-slot=select-trigger]]:min-w-0",
      "[&_[data-slot=select-trigger]]:w-full", "[&_[data-slot=select-trigger]]:max-w-full",
      "[&_[data-slot=select-trigger]]:text-base", "sm:[&_[data-slot=select-trigger]]:text-sm",
      "[&_[data-slot=select-value]]:min-w-0", "[&_[data-slot=select-value]]:truncate",
    ]));
  });

  it("declara fallback 100dvh, ancho completo móvil y límites 4xl/5xl de escritorio", () => {
    const { html } = renderDialog();
    expect(classTokens(html, "data-mock-dialog-content")).toEqual(expect.arrayContaining([
      "!fixed", "!left-0", "!top-[var(--station-dialog-top,0px)]",
      "!h-[var(--station-dialog-height,100dvh)]", "!w-full", "!max-w-full",
      "!translate-x-0", "!translate-y-0", "!rounded-none", "!p-0",
      "sm:!left-1/2", "sm:!top-[calc(var(--station-dialog-top,0px)+var(--station-dialog-height,100dvh)/2)]",
      "sm:!h-[calc(var(--station-dialog-height,100dvh)-2rem)]", "sm:!max-h-[900px]",
      "sm:!w-[calc(100vw-2rem)]", "sm:!max-w-4xl", "lg:!max-w-5xl",
    ]));
  });

  it("reserva safe-area superior en la cabecera sin convertirla en área de scroll", () => {
    const { html } = renderDialog();
    expect(classTokens(html, "data-mock-dialog-header")).toEqual(expect.arrayContaining([
      "shrink-0", "pt-[max(1rem,env(safe-area-inset-top))]", "sm:pt-4", "text-left",
    ]));
  });

  it.each([true, false])("SSR con open=%s no requiere window ni ejecuta el efecto visualViewport", (open) => {
    expect(typeof window).toBe("undefined");
    const { html, content } = renderDialog(open);
    expect(content.style).toEqual({});
    expect(openingTag(html, "data-mock-dialog-content")).not.toContain("style=");
    expect(html).toContain("data-station-form-body");
    // Rendering with mocked DialogContent says nothing about real open/closed
    // visibility, visualViewport listeners, virtual keyboard, focus or scrolling.
  });
});

// Read only: never import Stations (which would initialize app/API dependencies).
// Scope assertions to the create/edit wrapper and the shared form, not unrelated
// station cards, statistics, OCPP panels or other DialogContent instances.
const stationsSource = readFileSync(new URL("../pages/admin/Stations.tsx", import.meta.url), "utf8");
const stationsFile = ts.createSourceFile("Stations.tsx", stationsSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function descendants(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (child: ts.Node) => { found.push(child); ts.forEachChild(child, visit); };
  ts.forEachChild(node, visit);
  return found;
}

function jsxAttribute(element: ts.JsxElement, name: string) {
  return element.openingElement.attributes.properties.find(
    (attribute): attribute is ts.JsxAttribute => ts.isJsxAttribute(attribute) && attribute.name.getText(stationsFile) === name,
  );
}

describe("Stations — regresiones limitadas de integración de fuente", () => {
  it("el formulario final no tiene errores de sintaxis", () => {
    expect((stationsFile as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics).toHaveLength(0);
  });

  it("crear y editar usan el wrapper común con sus respectivos estados, acciones y formulario", () => {
    const wrappers = descendants(stationsFile).filter(
      (node): node is ts.JsxElement => ts.isJsxElement(node) && node.openingElement.tagName.getText(stationsFile) === "StationFormDialogContent",
    );
    expect(wrappers).toHaveLength(2);
    for (const [state, edit] of [["showCreateDialog", "false"], ["showEditDialog", "true"]] as const) {
      const wrapper = wrappers.find((element) => jsxAttribute(element, "open")?.initializer?.getText(stationsFile) === `{${state}}`);
      expect(wrapper, `wrapper for ${state}`).toBeDefined();
      expect(jsxAttribute(wrapper!, "title")).toBeDefined();
      expect(jsxAttribute(wrapper!, "description")).toBeDefined();
      expect(jsxAttribute(wrapper!, "actions")).toBeDefined();
      const childText = wrapper!.children.map((child) => child.getText(stationsFile)).join("");
      expect(childText).toContain(`renderStationForm(${edit})`);
      expect(descendants(wrapper!).some((node) => ts.isJsxElement(node) && node.openingElement.tagName.getText(stationsFile) === "DialogContent")).toBe(false);
    }
  });

  it("los grids de campos compartidos son de una columna móvil/dos sm y spans sólo sm", () => {
    const form = descendants(stationsFile).find(
      (node): node is ts.VariableDeclaration => ts.isVariableDeclaration(node) && node.name.getText(stationsFile) === "renderStationForm",
    );
    expect(form?.initializer).toBeDefined();
    const classes = descendants(form!.initializer!).filter(
      (node): node is ts.JsxAttribute => ts.isJsxAttribute(node) && node.name.getText(stationsFile) === "className" && !!node.initializer && ts.isStringLiteral(node.initializer),
    ).map((attribute) => (attribute.initializer as ts.StringLiteral).text.split(/\s+/));
    // gap-4 identifies field grids, excluding compact charger-profile summaries.
    const fieldGrids = classes.filter((tokens) => tokens.includes("grid") && tokens.includes("gap-4") &&
      (tokens.includes("grid-cols-2") || tokens.includes("sm:grid-cols-2")));
    expect(fieldGrids.length).toBeGreaterThan(0);
    for (const tokens of fieldGrids) {
      expect(tokens).toContain("sm:grid-cols-2");
      // CSS grid without a base template also has one implicit column here;
      // the existing tariff grid legitimately uses that equivalent form.
      const mobileColumns = tokens.filter((token) => token.startsWith("grid-cols-"));
      expect(mobileColumns.every((token) => token === "grid-cols-1")).toBe(true);
      expect(tokens).not.toContain("grid-cols-2");
    }
    const spanningFields = descendants(form!.initializer!).filter(
      (node): node is ts.JsxElement => ts.isJsxElement(node) && ts.isJsxElement(node.parent),
    ).filter((element) => {
      const parentClass = jsxAttribute(element.parent as ts.JsxElement, "className")?.initializer;
      if (!parentClass || !ts.isStringLiteral(parentClass)) return false;
      const parentTokens = parentClass.text.split(/\s+/);
      return parentTokens.includes("grid") && parentTokens.includes("gap-4");
    }).map((element) => jsxAttribute(element, "className")?.initializer).filter(
      (initializer): initializer is ts.StringLiteral => !!initializer && ts.isStringLiteral(initializer),
    ).map((initializer) => initializer.text.split(/\s+/)).filter(
      (tokens) => tokens.includes("col-span-2") || tokens.includes("sm:col-span-2"),
    );
    expect(spanningFields.length).toBeGreaterThan(0);
    for (const tokens of spanningFields) {
      expect(tokens).toContain("sm:col-span-2");
      expect(tokens).not.toContain("col-span-2");
    }
  });
});

it("deshabilita declarativamente el cierre durante una operación protegida", () => {
  const { html } = renderDialog(true, true);
  const close = openingTag(html, 'aria-label="Cerrar formulario de estación"');
  expect(close).toMatch(/\bdisabled(?:=|\s|>)/);
});
