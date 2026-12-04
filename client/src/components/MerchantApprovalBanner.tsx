import { Link } from "wouter";
import { Gift, ChevronRight } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";

/** Inline and limited to browsing views; never covers charging controls or the support composer. */
export function MerchantApprovalBanner({ visible = true }: { visible?: boolean }) {
  const { isAuthenticated } = useAuth();
  const redemptions = trpc.merchantRewards.myRedemptions.useQuery(undefined, {
    enabled: visible && isAuthenticated,
    refetchInterval: visible && isAuthenticated ? 10_000 : false,
    refetchIntervalInBackground: false,
  });
  if (!visible || !isAuthenticated) return null;
  const pending = redemptions.data?.filter(r => r.status === "REQUESTED" && r.expiresAt > Date.now()) ?? [];
  if (!pending.length) return null;
  return (
    <div className="px-4 pt-3 pb-1">
      <Link href="/rewards" className="flex min-h-12 items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-foreground" aria-label="Revisar autorización de canje de puntos">
        <Gift className="h-5 w-5 shrink-0 text-emerald-500" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{pending.length === 1 ? "Autoriza tu canje de puntos" : `${pending.length} canjes esperan tu autorización`}</p>
          <p className="text-xs text-muted-foreground">Revisa comercio y puntos antes de aceptar. No se ha descontado tu saldo.</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </Link>
    </div>
  );
}
