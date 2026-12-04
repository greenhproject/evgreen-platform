import { Gift, MapPin, ShoppingBag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { MerchantBenefit } from "@shared/merchant-rewards";
import { formatCop, formatDate, formatPoints } from "./merchants/helpers";
import type { ReactNode } from "react";
export default function RewardsMerchantCard({
  benefit,
  availableBalance,
  action,
  management = false,
}: {
  benefit: MerchantBenefit;
  availableBalance?: number;
  action?: ReactNode;
  management?: boolean;
}) {
  const eligible =
    availableBalance === undefined || availableBalance >= benefit.points;
  return (
    <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-border bg-primary/5 p-5">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {benefit.type === "PRODUCT" ? (
            <ShoppingBag className="size-5" />
          ) : (
            <Gift className="size-5" />
          )}
        </div>
        <Badge
          variant="outline"
          className="h-auto whitespace-normal py-1 text-xs"
        >
          {benefit.type === "PRODUCT"
            ? "Producto"
            : benefit.type === "DISCOUNT"
              ? "Descuento"
              : "Producto + descuento"}
        </Badge>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          {benefit.merchantName}
        </p>
        <h3 className="mt-2 text-lg font-semibold tracking-tight">
          {benefit.title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {benefit.description ||
            "Presenta tu código temporal de Rewards en el comercio para solicitar este beneficio."}
        </p>
        <div className="my-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xl font-semibold">
              {formatPoints(benefit.points)}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                puntos
              </span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Valor: {formatCop(benefit.valueCop)}
            </p>
          </div>
          {availableBalance !== undefined && (
            <Badge
              variant="outline"
              className={
                eligible
                  ? "border-primary/30 text-primary"
                  : "text-muted-foreground"
              }
            >
              {eligible
                ? "Saldo suficiente"
                : `Faltan ${formatPoints(benefit.points - availableBalance)} puntos`}
            </Badge>
          )}
        </div>
        <dl className="space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <div>Compra mínima: {formatCop(benefit.minPurchaseCop)}</div>
          <div>
            Stock:{" "}
            {benefit.stock === null
              ? "Sin límite"
              : benefit.stock === 0
                ? "Agotado"
                : benefit.stock}{" "}
            · Máx. {benefit.perUserLimit} canjes por cliente
          </div>
          {benefit.startsAt && <div>Desde: {formatDate(benefit.startsAt)}</div>}
          {benefit.endsAt && <div>Hasta: {formatDate(benefit.endsAt)}</div>}
          {management && (
            <div>
              Financiación:{" "}
              {benefit.funding === "MERCHANT"
                ? "Comercio"
                : benefit.fundingApproved
                  ? "EVGreen aprobada"
                  : "EVGreen pendiente de aprobación"}
            </div>
          )}
          {management && (
            <div>
              {benefit.active ? "Habilitado" : "Deshabilitado"} ·{" "}
              {benefit.branchId
                ? `Sucursal ${benefit.branchId}`
                : "Todas / virtual"}
            </div>
          )}
        </dl>
        {action && <div className="mt-auto pt-5">{action}</div>}
      </div>
    </article>
  );
}
