import { describe, expect, it } from "vitest";
import { benefitInput, merchantProfileInput, redemptionRequestInput, merchantRoles, MERCHANT_WIZARD_STEPS } from "./merchant-rewards";

const benefit = { merchantId: 1, title: "Café", type: "PRODUCT", points: 100, valueCop: 0 };
const profile = { merchantId: 1, name: "Tienda piloto", type: "PHYSICAL", taxId: "900123456", contactEmail: "tienda@example.com" };
const request = { merchantId: 1, benefitId: 1, customerCode: "ABCD1234EFGH", purchaseCop: 0, orderReference: "order-1", idempotencyKey: "operation-1" };

describe("Contrato del portal de comercios aliados", () => {
  it("mantiene seis pasos y cuatro permisos internos sin sustituir el rol global", () => {
    expect(MERCHANT_WIZARD_STEPS).toHaveLength(6);
    expect(merchantRoles).toEqual(["OWNER", "MANAGER", "CASHIER", "INTEGRATOR"]);
  });
  it("acepta producto gratuito sin inventar un importe mínimo", () => {
    expect(benefitInput.parse(benefit).valueCop).toBe(0);
    expect(benefitInput.parse(benefit).minPurchaseCop).toBe(0);
  });
  it("acepta inventario cero y distingue de inventario ilimitado", () => {
    expect(benefitInput.parse({ ...benefit, stock: 0 }).stock).toBe(0);
    expect(benefitInput.parse(benefit).stock).toBeNull();
  });
  it("rechaza puntos negativos o fraccionarios para beneficios", () => {
    for (const points of [-1, 0, 1.5]) expect(benefitInput.safeParse({ ...benefit, points }).success).toBe(false);
  });
  it("rechaza fechas invertidas y acepta fechas UTC crecientes", () => {
    expect(benefitInput.safeParse({ ...benefit, startsAt: 2000, endsAt: 1000 }).success).toBe(false);
    expect(benefitInput.safeParse({ ...benefit, startsAt: 1000, endsAt: 2000 }).success).toBe(true);
  });
  it("no permite datos de contacto incompletos al guardar perfil", () => {
    expect(merchantProfileInput.safeParse({ ...profile, contactEmail: "incorrecto" }).success).toBe(false);
    expect(merchantProfileInput.safeParse(profile).success).toBe(true);
  });
  it("conserva campos vacíos opcionales para edición sin valores hardcodeados", () => {
    const result = merchantProfileInput.parse({ ...profile, phone: "", address: "", website: "" });
    expect(result.phone).toBe(""); expect(result.address).toBe(""); expect(result.website).toBe("");
  });
  it("exige referencia de pedido y clave de idempotencia por canje", () => {
    expect(redemptionRequestInput.safeParse(request).success).toBe(true);
    expect(redemptionRequestInput.safeParse({ ...request, orderReference: "" }).success).toBe(false);
    expect(redemptionRequestInput.safeParse({ ...request, idempotencyKey: "" }).success).toBe(false);
  });
  it("no acepta un canje sin código temporal del cliente", () => {
    expect(redemptionRequestInput.safeParse({ ...request, customerCode: "" }).success).toBe(false);
  });
});
