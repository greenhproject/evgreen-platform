import { describe, expect, it } from "vitest";
import { humanizeSpaceError, safeSpacePersistenceError } from "../../shared/space-save-errors";

describe("errores de guardado de Espacios", () => {
  it("no confunde una consulta fallida con el separador decimal", () => {
    const message = humanizeSpaceError("Failed query: update `space_submissions` set `name`=?\nparams: Nombre privado", "actualizar");
    expect(message).toContain("fallo de guardado");
    expect(message).not.toMatch(/Nombre privado|params|space_submissions|Revisa los valores numéricos|puedes usar punto/i);
  });
  it("explica un problema de columnas como configuración, no cifras del usuario", () => {
    expect(humanizeSpaceError("Failed query: insert into space_submissions. Unknown column 'secret_field'", "crear")).toContain("configuración");
  });
  it("identifica un desbordamiento de ROI y no culpa al solar", () => {
    const message = safeSpacePersistenceError({ message: "Failed query: update crowdfunding_projects params: privado", cause: { message: "Out of range value for column 'estimatedRoiPercent' at row 1" } });
    expect(message).toContain("ROI");
    expect(message).toContain("inversión en pesos COP");
    expect(message).not.toMatch(/privado|row 1|crowdfunding_projects/);
  });
  it("conserva las validaciones de campo que sí son accionables", () => {
    expect(humanizeSpaceError("La energía frente al consumo debe estar entre 0 % y 1000 %", "actualizar")).toContain("1000 %");
  });
  it("oculta SQL, datos privados y errores inesperados en servidor", () => {
    expect(safeSpacePersistenceError(new Error("El correo privado@example.invalid falló"))).not.toContain("privado");
    expect(humanizeSpaceError("SQLSTATE[22003]: select password from users", "crear")).not.toContain("password");
    expect(safeSpacePersistenceError({ message: "outer", cause: { message: "Unknown column 'credential'" } })).not.toContain("credential");
  });
  it("resiste causas cíclicas y errores sin mensaje", () => {
    const cyclic: any = { message: "Failed query: private" }; cyclic.cause = cyclic;
    expect(safeSpacePersistenceError(cyclic)).toContain("fallo de guardado");
    expect(safeSpacePersistenceError(null)).toContain("fallo de guardado");
    expect(humanizeSpaceError("", "crear")).toContain("crear");
  });
});
