import { describe, expect, it } from "vitest";
import { hasRecordedLetterSignature } from "./letter-signature-record";

const signature = { letterAcceptedAt: "2026-08-18 11:00:00", letterSignerName: "Firmante registrado", letterSignerDocument: "000000000" };

describe("disponibilidad de constancia desde el registro de firma", () => {
  it.each(["2026-08-18 11:00:00", "2026-08-18T11:00:00Z", "2026-08-18T06:00:00-05:00", new Date("2026-08-18T11:00:00Z")])("acepta la fecha original %s con firmante/documento conservados", letterAcceptedAt => {
    expect(hasRecordedLetterSignature({ ...signature, letterAcceptedAt })).toBe(true);
  });
  it.each([
    { letterAcceptedAt: null }, { letterAcceptedAt: "" }, { letterAcceptedAt: "invalid" },
    { letterAcceptedAt: new Date("invalid") }, { letterSignerName: null }, { letterSignerName: "  " },
    { letterSignerDocument: null }, { letterSignerDocument: "" },
  ])("rechaza evidencia incompleta %j", patch => {
    expect(hasRecordedLetterSignature({ ...signature, ...patch })).toBe(false);
  });
  it("no infiere firma del estado del pipeline ni de datos del postulante", () => {
    expect(hasRecordedLetterSignature({})).toBe(false);
  });
});
