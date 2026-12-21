import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpLink } from "@trpc/client";
import superjson from "superjson";
import { trpc } from "../../client/src/lib/trpc";
import {
  GridAuthorizationForm,
  type GridAuthorizationFormProps,
} from "../../client/src/components/spaces/GridAuthorizationForm";
import {
  GRID_AUTHORIZATION_DEFAULT_OPERATOR,
  gridAuthorizationFieldsSchema,
  validateGridAuthorizationFields,
  type GridAuthorizationFields,
} from "../../shared/space-grid-authorization";

// Only the transport is intercepted. Hooks, providers, UI and validators are real.
// SSR must not request a draft, open a viewer or touch browser storage.
const transport = vi.fn(async () => {
  throw new Error("Unexpected transport during SSR");
});
const onBusyChange = vi.fn();
const token = "private-grid-authorization-token-not-for-markup";

function renderForm(overrides: Partial<GridAuthorizationFormProps> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const client = trpc.createClient({
    links: [
      httpLink({
        url: "https://unused.invalid/api/trpc",
        transformer: superjson,
        fetch: transport,
      }),
    ],
  });
  try {
    return renderToStaticMarkup(
      createElement(
        trpc.Provider,
        { client, queryClient },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(GridAuthorizationForm, {
            token,
            applicantType: "NATURAL",
            onBusyChange,
            ...overrides,
          })
        )
      )
    );
  } finally {
    queryClient.clear();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  // The existing Vitest pipeline uses the classic JSX transform.
  vi.stubGlobal("React", React);
});
afterEach(() => vi.unstubAllGlobals());

describe("Preparación inline de autorización: SSR sin efectos secundarios", () => {
  it.each(["NATURAL", "JURIDICA"] as const)(
    "ofrece preparación explícita para %s sin descargar ni exponer el token",
    applicantType => {
      const html = renderForm({ applicantType });
      expect(html).toContain("Preparar autorización para firmar");
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('hidden=""');
      expect(html).toContain("min-h-12");
      expect(html).not.toContain(token);
      expect(html).not.toContain("href=");
      expect(html).not.toContain('type="date"');
      expect(html).not.toContain('type="checkbox"');
      expect(html).not.toContain('role="dialog"');
      expect(html).not.toContain('disabled=""');
      expect(html).not.toMatch(/documento completo|autorización firmada/i);
      expect(transport).not.toHaveBeenCalled();
      expect(onBusyChange).not.toHaveBeenCalled();
    }
  );

  it("no identifica al postulante como propietario y explica el paso de firma/carga", () => {
    const html = renderForm();
    expect(html).toContain(
      "Verifica que estos datos correspondan al propietario o representante legal. Si hay varios propietarios deben autorizar quienes correspondan."
    );
    expect(html).toContain(
      "Descarga, firma y luego carga la autorización en esta misma tarjeta."
    );
  });

  it("respeta el bloqueo externo sin convertirlo en una solicitud propia", () => {
    const html = renderForm({ disabled: true });
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain("Preparar autorización para firmar");
    expect(transport).not.toHaveBeenCalled();
    expect(onBusyChange).not.toHaveBeenCalled();
  });

  it("no habilita solicitudes sin token", () => {
    expect(renderForm({ token: "" })).toContain('disabled=""');
    expect(transport).not.toHaveBeenCalled();
  });
});

const validFields: GridAuthorizationFields = {
  ownerName: "María Propietaria",
  ownerDocument: "12345678",
  ownerDocumentType: "C.C.",
  companyName: "",
  companyNit: "",
  city: "Bogotá",
  department: "",
  address: "Calle 10 # 20-30",
  propertyId: "50N-123456",
  gridOperator: GRID_AUTHORIZATION_DEFAULT_OPERATOR,
};

describe("Contrato real de campos usado por el formulario", () => {
  it("permite un departamento vacío y no exige empresa a una persona natural", () => {
    expect(validateGridAuthorizationFields(validFields, "NATURAL")).toEqual(
      validFields
    );
  });

  it.each([
    { companyName: "", companyNit: "" },
    { companyName: "Propietaria S.A.S.", companyNit: "" },
    { companyName: "", companyNit: "901.000.000-1" },
  ])("exige razón social y NIT para persona jurídica: %j", company => {
    expect(() =>
      validateGridAuthorizationFields(
        { ...validFields, ...company },
        "JURIDICA"
      )
    ).toThrow();
  });

  it("admite corregir el operador y normaliza espacios sin inventar datos", () => {
    const fields = validateGridAuthorizationFields(
      {
        ...validFields,
        companyName: "  Propietaria S.A.S.  ",
        companyNit: "901.000.000-1",
        gridOperator: "  Otro operador de red  ",
      },
      "JURIDICA"
    );
    expect(fields.companyName).toBe("Propietaria S.A.S.");
    expect(fields.gridOperator).toBe("Otro operador de red");
  });

  it.each([
    { ownerName: "" },
    { ownerDocument: "" },
    { ownerDocumentType: "NIT" },
    { city: "" },
    { address: "" },
    { propertyId: "" },
    { gridOperator: "" },
    { ownerName: "Propietario\ntercero" },
    { propertyId: "x".repeat(121) },
  ])("no acepta campos incompletos o inválidos para descargar: %j", changes => {
    expect(
      gridAuthorizationFieldsSchema.safeParse({ ...validFields, ...changes })
        .success
    ).toBe(false);
  });
});
