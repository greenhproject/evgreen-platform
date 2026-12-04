import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ChevronDown,
  Gift,
  LayoutDashboard,
  Plus,
  ScanLine,
  Settings2,
  ShieldCheck,
  Store,
  Users,
  Webhook,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MerchantProfile } from "@shared/merchant-rewards";
import { MERCHANT_ROLE_LABELS } from "@shared/merchant-rewards";
import { permissions, type MerchantTab } from "./merchants/helpers";
import { actionClass, brandClass, MerchantStatus } from "./merchants/Shared";
const navigation = [
  { id: "overview", label: "Resumen", icon: LayoutDashboard },
  { id: "benefits", label: "Beneficios", icon: Gift },
  { id: "cashier", label: "Caja y canjes", icon: ScanLine },
  { id: "team", label: "Equipo", icon: Users },
  { id: "integration", label: "Integración", icon: Webhook },
  { id: "settings", label: "Mi comercio", icon: Settings2 },
] as const;
export default function MerchantLayout({
  children,
  merchants,
  merchant,
  tab,
  onTab,
  onMerchant,
  onCreate,
}: {
  children: ReactNode;
  merchants: MerchantProfile[];
  merchant?: MerchantProfile;
  tab: MerchantTab;
  onTab: (tab: MerchantTab) => void;
  onMerchant: (id: number) => void;
  onCreate: () => void;
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const access = merchant ? permissions(merchant.role) : null;
  const items = navigation.filter(
    item =>
      !access ||
      ((item.id !== "cashier" || access.cashier) &&
        (item.id !== "team" || access.team) &&
        (item.id !== "integration" || access.integration) &&
        (item.id !== "settings" || access.manage))
  );
  return (
    <div
      className={`${brandClass} min-h-dvh bg-background text-foreground [padding-bottom:env(safe-area-inset-bottom)]`}
    >
      <header className="border-b border-border bg-card text-card-foreground [padding-top:env(safe-area-inset-top)]">
        <div className="grid grid-cols-1 items-center gap-3 px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-5 sm:px-6 lg:px-8">
          <Link
            href="/profile"
            className="flex min-h-11 shrink-0 items-center gap-3"
            aria-label="Volver a EVGreen"
          >
            {logoFailed ? (
              <span className="flex items-center gap-2 text-lg font-bold">
                <Zap className="size-6 text-primary" />
                EVGreen
              </span>
            ) : (
              <img
                onError={() => setLogoFailed(true)}
                src="https://files.manuscdn.com/user_upload_by_module/session_file/310519663169336317/gekxZzGAUtRrZBzW.png"
                alt="EVGreen"
                className="h-9 w-28 object-contain"
              />
            )}
            <span className="border-l border-border pl-3 text-sm font-semibold">
              Commerce<span className="text-primary">+</span>
            </span>
          </Link>
          <div className="flex min-w-0 items-center justify-end gap-3">
            <Link
              href="/rewards"
              className="hidden min-h-11 items-center gap-2 text-sm text-muted-foreground sm:flex"
            >
              <Gift className="size-4" /> Mis recompensas
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className={`${actionClass} w-full min-w-0 justify-between gap-3 sm:w-auto sm:max-w-72`}
                >
                  <Store className="size-4 shrink-0 text-primary" />
                  <span className="truncate">
                    {merchant?.name || "Seleccionar comercio"}
                  </span>
                  <ChevronDown className="size-4 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-[min(20rem,calc(100vw-2rem))]"
              >
                {merchants.map(m => (
                  <DropdownMenuItem
                    key={m.id}
                    className="min-h-11 cursor-pointer"
                    onSelect={() => onMerchant(m.id)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {m.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {MERCHANT_ROLE_LABELS[m.role]}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={onCreate}
                  className="min-h-11 cursor-pointer"
                >
                  <Plus className="size-4" />
                  Crear otro comercio
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <div className="grid min-w-0 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="border-b border-border bg-card/40 lg:min-h-[calc(100dvh-82px)] lg:border-r lg:border-b-0">
          <div className="hidden p-6 lg:block">
            <p className="text-xs font-medium uppercase tracking-[.16em] text-muted-foreground">
              Centro de comercios
            </p>
            <p className="mt-4 break-words font-semibold">
              {merchant?.name || "Tu próximo aliado"}
            </p>
            {merchant && (
              <>
                <p className="my-2 text-xs text-muted-foreground">
                  {MERCHANT_ROLE_LABELS[merchant.role]}
                </p>
                <MerchantStatus status={merchant.status} />
              </>
            )}
          </div>
          <nav
            aria-label="Secciones del comercio"
            className="hidden grid-cols-6 gap-1 p-3 md:grid lg:flex lg:flex-col"
          >
            {items.map(item => (
              <button
                key={item.id}
                onClick={() => onTab(item.id)}
                aria-current={tab === item.id ? "page" : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === item.id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <item.icon className="size-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="p-3 md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className={`${actionClass} w-full justify-between`}
                >
                  {items.find(i => i.id === tab)?.label || "Resumen"}
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-[calc(100vw-2rem)]">
                {items.map(item => (
                  <DropdownMenuItem
                    key={item.id}
                    className="min-h-12"
                    onSelect={() => onTab(item.id)}
                  >
                    <item.icon className="size-4" />
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="hidden p-6 lg:block">
            <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-4">
              <ShieldCheck className="mb-2 size-5 text-primary" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                El cliente autoriza. Tu comercio confirma. Cada canje deja un
                comprobante.
              </p>
            </div>
            <Link
              href="/profile"
              className="mt-6 flex min-h-11 items-center gap-2 text-sm text-muted-foreground"
            >
              <ArrowLeft className="size-4" />
              Volver a mi cuenta
            </Link>
          </div>
        </aside>
        <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
