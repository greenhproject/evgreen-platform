import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const classes = (value: string | undefined) => (value ?? "").split(/\s+/).filter(Boolean).sort();

const GRADIENT = ["bg-gradient-to-r", "from-emerald-900", "to-emerald-900", "via-green-800"];

// El encabezado verde llega hasta detrás de la hora y la batería. Si esta
// prueba falla, compara en un teléfono con la versión publicada antes de
// actualizar los valores: ver docs/android-borde-a-borde-y-r8-2026-12-28.md.
describe("Encabezado verde detrás de la barra de estado", () => {
  const layout = read("client/src/layouts/UserLayout.tsx");
  const header = layout.match(/<header className="([^"]*)">[\s\S]*?<div className="([^"]*)">\s*<div className="([^"]*)">/);

  it("conserva el degradado y deja el espacio de la hora dentro de él", () => {
    expect(classes(header?.[1])).toEqual(classes("sticky top-0 z-50"));
    expect(classes(header?.[2])).toEqual(
      classes(`${GRADIENT.join(" ")} border-b border-emerald-700/50 shadow-lg shadow-emerald-900/20 safe-area-inset-top pb-1.5`),
    );
  });

  it("conserva la altura de la fila de contenido", () => {
    expect(classes(header?.[3])).toEqual(classes("grid grid-cols-[auto_1fr_auto] items-center h-12 px-4"));
  });

  it("calcula el espacio superior con el valor que entrega el teléfono", () => {
    expect(read("client/src/index.css")).toMatch(
      /\.safe-area-inset-top\s*\{\s*padding-top:\s*max\(1rem, env\(safe-area-inset-top\)\);\s*\}/,
    );
    expect(read("client/index.html")).toMatch(/<meta[^>]*name="viewport"[^>]*viewport-fit=cover/);
  });

  it("no suma un margen a la barra que Android ya reservó", () => {
    expect(read("client/src/index.css")).toMatch(
      /\.android-native \.safe-area-inset-top\s*\{\s*padding-top:\s*env\(safe-area-inset-top\);\s*\}/,
    );
    expect(read("client/src/main.tsx")).toContain("document.documentElement.classList.add('android-native')");
  });

  it("pinta la misma franja sobre el mapa", () => {
    const strip = read("client/src/pages/user/Map.tsx").match(/data-testid="map-status-bar"\s*className="([^"]*)"/);
    expect(classes(strip?.[1])).toEqual(
      classes(`absolute inset-x-0 top-0 h-[env(safe-area-inset-top)] ${GRADIENT.join(" ")}`),
    );
  });

  it("no reserva la franja por segunda vez desde Android", () => {
    const activity = read("android/app/src/main/java/com/greenhproject/evgreen/MainActivity.java");
    expect(activity).not.toMatch(/WindowInsets|setPadding|setFitsSystemWindows/);
    expect(read("android/app/src/main/res/values/styles.xml")).not.toContain("fitsSystemWindows");
  });

  it("usa íconos claros sobre el verde en Android", () => {
    expect(read("client/src/main.tsx")).toContain("SystemBars.setStyle({ style: SystemBarsStyle.Dark })");
  });
});
