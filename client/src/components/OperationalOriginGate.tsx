import { useEffect, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { isCapacitorNative } from "@/const";
import { getOperationalNavigationTarget } from "@shared/operational-origin";

function currentTarget(authenticatedHome = false): string | null {
  if (typeof window === "undefined" || isCapacitorNative()) return null;
  return getOperationalNavigationTarget({
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    authenticatedHome,
  });
}

function replaceOrigin(target: string) {
  // No transferir el contexto del dominio anterior como Referer.
  let meta = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "referrer";
    document.head.appendChild(meta);
  }
  meta.content = "no-referrer";
  window.location.replace(target);
}

/** Antes de montar React: los enlaces operativos no ejecutan ni auth ni charging. */
export function redirectLegacyOperationalEntry(): boolean {
  const target = currentTarget();
  if (!target) return false;
  replaceOrigin(target);
  return true;
}

function MovingToApp({ target }: { target: string }) {
  useEffect(() => replaceOrigin(target), [target]);
  return <p role="status" className="p-6 text-center">Abriendo la aplicación EVGreen…</p>;
}

function LegacyHomeGate({ children }: { children: ReactNode }) {
  // Sólo auth.me; no montar RoleBasedRedirect/banners antes de decidir el origen.
  // Una cookie o un perfil de localStorage no acredita una sesión válida.
  const { isAuthenticated, loading } = useAuth();
  const target = currentTarget(isAuthenticated);
  if (target) return <MovingToApp target={target} />;
  if (loading) return <p role="status" className="p-6 text-center">Cargando EVGreen…</p>;
  return <>{children}</>;
}

/** También bloquea los hijos en la misma renderización de una navegación SPA. */
export function OperationalOriginGate({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const target = currentTarget();
  if (target) return <MovingToApp target={target} />;

  const legacyHome = location === "/" && typeof window !== "undefined" &&
    !isCapacitorNative() &&
    getOperationalNavigationTarget({
      hostname: window.location.hostname,
      pathname: "/",
      authenticatedHome: true,
    }) !== null;
  if (legacyHome) return <LegacyHomeGate>{children}</LegacyHomeGate>;
  return <>{children}</>;
}
