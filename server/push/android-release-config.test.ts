import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import capacitorConfig from "../../capacitor.config";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// Requisitos de Google Play: R8 activo y sin APIs de borde a borde obsoletas.
describe("Configuración de publicación en Android", () => {
  it("incluye todos los plugins nativos instalados, salvo status-bar", () => {
    const { dependencies, devDependencies } = JSON.parse(read("package.json")) as Record<string, Record<string, string>>;
    const core = ["android", "ios", "core", "cli"].map((name) => `@capacitor/${name}`);
    const plugins = Object.keys({ ...dependencies, ...devDependencies }).filter(
      (name) => /^@(capacitor|capacitor-[a-z]+|capawesome)\//.test(name) && !core.includes(name),
    );
    const expected = plugins.filter((name) => name !== "@capacitor/status-bar");

    expect([...(capacitorConfig.android?.includePlugins ?? [])].sort()).toEqual(expected.sort());
  });

  it("no enlaza status-bar en el proyecto Android", () => {
    expect(read("android/app/capacitor.build.gradle")).not.toContain("status-bar");
    expect(read("android/capacitor.settings.gradle")).not.toContain("status-bar");
  });

  it("publica con R8 y reducción de recursos", () => {
    const gradle = read("android/app/build.gradle");
    expect(gradle).toMatch(/^\s*minifyEnabled true$/m);
    expect(gradle).toMatch(/^\s*shrinkResources true$/m);
  });
});
