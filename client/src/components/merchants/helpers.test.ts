import { describe, expect, it } from "vitest";
import {
  dateTimestamp,
  docsUrl,
  localDateInput,
  parseInteger,
  parsePortalQuery,
  permissions,
  stableOrderKey,
  type OrderAttempt,
} from "./helpers";
import { benefitInput } from "../../../../shared/merchant-rewards";

describe("Commerce UI numeric input", () => {
  it.each([
    ["0", 0],
    ["5.000", 5000],
    ["5000", 5000],
    ["5.000,00", 5000],
    ["1 000", 1000],
    ["0,00", 0],
  ])("parses %s without changing commercial value", (input, expected) =>
    expect(parseInteger(input as string)).toBe(expected)
  );
  it.each([
    "",
    " ",
    "-1",
    "5,20",
    "1.5",
    "NaN",
    "Infinity",
    "9007199254740992",
    "abc",
  ])(
    "rejects invalid integer %s instead of silently converting or rounding",
    input => expect(() => parseInteger(input)).toThrow()
  );
  it("rejects zero points but allows zero purchase/value", () => {
    expect(() => parseInteger("0", "Puntos", 1)).toThrow();
    expect(parseInteger("0", "Compra")).toBe(0);
  });
  it("preserves null stock, zero purchase and funding review contract", () => {
    const data = benefitInput.parse({
      merchantId: 1,
      title: "Café",
      type: "PRODUCT",
      points: 10,
      valueCop: 0,
      minPurchaseCop: 0,
      stock: null,
      funding: "EVGREEN",
    });
    expect(data.stock).toBeNull();
    expect(data.valueCop).toBe(0);
    expect(data.funding).toBe("EVGREEN");
  });
  it("validates dates without reversing date boundaries", () => {
    const base = {
      merchantId: 1,
      title: "Café",
      type: "PRODUCT",
      points: 10,
      valueCop: 0,
    };
    expect(
      benefitInput.safeParse({ ...base, startsAt: 2000, endsAt: 1000 }).success
    ).toBe(false);
    expect(dateTimestamp("")).toBeNull();
    expect(() => dateTimestamp("invalid")).toThrow();
    const time = 1764600000000;
    expect(dateTimestamp(localDateInput(time))).toBe(time);
  });
});
describe("membership permissions never global user roles", () => {
  it("cashier cannot manage, reverse, integrate or team", () =>
    expect(permissions("CASHIER")).toEqual({
      manage: false,
      cashier: true,
      reverse: false,
      team: false,
      integration: false,
      integrationEdit: false,
      activate: false,
    }));
  it("integrator can manage API only, not cash register", () => {
    const p = permissions("INTEGRATOR");
    expect(p.integrationEdit).toBe(true);
    expect(p.cashier).toBe(false);
    expect(p.manage).toBe(false);
    expect(p.team).toBe(false);
  });
  it("manager can reverse and view integration but not create keys or approve activation", () => {
    const p = permissions("MANAGER");
    expect(p.reverse).toBe(true);
    expect(p.integration).toBe(true);
    expect(p.integrationEdit).toBe(false);
    expect(p.activate).toBe(false);
  });
  it("owner is full tenant operator", () =>
    expect(Object.values(permissions("OWNER")).every(Boolean)).toBe(true));
});
describe("stable operation identity", () => {
  it("reuses a key for retries with identical order payload", () => {
    const map = new Map<string, OrderAttempt>();
    expect(stableOrderKey(map, "ORDER1", { points: 10 }, () => "key-one")).toBe(
      "key-one"
    );
    expect(stableOrderKey(map, "ORDER1", { points: 10 }, () => "key-two")).toBe(
      "key-one"
    );
  });
  it("refuses a changed payload for the same order", () => {
    const map = new Map<string, OrderAttempt>();
    stableOrderKey(map, "ORDER1", { points: 10 }, () => "key-one");
    expect(() => stableOrderKey(map, "ORDER1", { points: 20 })).toThrow(
      "pedido"
    );
  });
  it("new order uses new identity", () => {
    const map = new Map<string, OrderAttempt>();
    stableOrderKey(map, "ORDER1", {}, () => "key-one");
    expect(stableOrderKey(map, "ORDER2", {}, () => "key-two")).toBe("key-two");
  });
});
describe("navigation and canonical downloads", () => {
  it("validates unknown sections and invalid tenant ids", () => {
    expect(parsePortalQuery("?tab=unknown&merchant=-1")).toEqual({
      tab: "overview",
      merchantId: null,
    });
    expect(parsePortalQuery("?tab=cashier&merchant=42")).toEqual({
      tab: "cashier",
      merchantId: 42,
    });
    expect(parsePortalQuery("?merchant=0.5").merchantId).toBeNull();
  });
  it("supports web relative and VITE_API_URL-aware native documents", () => {
    expect(docsUrl("quickstart.md")).toBe(
      "/api/merchant-rewards/v1/docs/quickstart.md"
    );
    expect(docsUrl("postman.json", "https://app.evgreen.lat/")).toBe(
      "https://app.evgreen.lat/api/merchant-rewards/v1/docs/postman.json"
    );
  });
});
