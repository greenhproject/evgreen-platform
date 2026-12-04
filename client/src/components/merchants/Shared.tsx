import type { ReactNode } from "react";
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Store,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  MERCHANT_STATUS_LABELS,
  REDEMPTION_STATUS_LABELS,
  type MerchantProfile,
  type MerchantRedemption,
} from "@shared/merchant-rewards";
import { formatCop, formatDate, formatPoints } from "./helpers";
import { openLoginBrowser } from "@/const";
import { toast } from "sonner";
export const brandClass =
  "[--primary:oklch(0.72_0.19_145)] [--primary-foreground:oklch(0.15_0.02_145)] [--ring:oklch(0.72_0.19_145)]";
export const actionClass =
  "min-h-11 whitespace-normal active:scale-[.98] transition-transform";
export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border border-border bg-card text-card-foreground p-4 shadow-sm sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}
export function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {description && (
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block min-w-0 space-y-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && (
        <span className="block text-xs leading-relaxed text-muted-foreground">
          {hint}
        </span>
      )}
    </label>
  );
}
export function TextField({
  label,
  hint,
  ...props
}: React.ComponentProps<typeof Input> & { label: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Input {...props} className={`min-h-11 ${props.className || ""}`} />
    </Field>
  );
}
export function SelectField({
  label,
  children,
  ...props
}: React.ComponentProps<"select"> & { label: string }) {
  return (
    <Field label={label}>
      <select
        {...props}
        className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </select>
    </Field>
  );
}
export function ErrorNotice({
  error,
  retry,
}: {
  error: { message: string } | string | null | undefined;
  retry?: () => void;
}) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="my-3 flex flex-wrap items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <p className="min-w-0 flex-1 break-words">
        {typeof error === "string" ? error : error.message}
      </p>
      {retry && (
        <Button variant="outline" className={actionClass} onClick={retry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}
export function Loading({ text = "Cargando información…" }: { text?: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-xl p-6 text-sm text-muted-foreground"
    >
      <Loader2 className="size-5 animate-spin" />
      {text}
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border px-5 py-10">
      <Store className="mb-4 size-8 text-primary" />
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-5 mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action}
    </div>
  );
}
export function AuthRequired({ loading = false }: { loading?: boolean }) {
  if (loading) return <Loading text="Verificando tu sesión…" />;
  return (
    <div className="mx-auto max-w-lg p-6">
      <Panel>
        <ShieldCheck className="mb-5 size-9 text-primary" />
        <SectionTitle
          title="Tus recompensas, protegidas"
          description="Inicia sesión en EVGreen para administrar tu comercio o autorizar tus canjes. Tus roles actuales no cambian."
        />
        <Button
          className={`${actionClass} w-full`}
          onClick={() =>
            void openLoginBrowser().catch(e => toast.error(e.message))
          }
        >
          Iniciar sesión <ArrowRight className="size-4" />
        </Button>
      </Panel>
    </div>
  );
}
export function MerchantStatus({
  status,
}: {
  status: MerchantProfile["status"];
}) {
  return (
    <Badge
      variant="outline"
      className={`h-auto max-w-full whitespace-normal py-1 ${status === "ACTIVE" ? "border-primary/30 bg-primary/10 text-primary" : status === "PENDING" ? "border-amber-500/30 text-amber-400" : "text-muted-foreground"}`}
    >
      {MERCHANT_STATUS_LABELS[status]}
    </Badge>
  );
}
export function RedemptionStatus({
  status,
}: {
  status: MerchantRedemption["status"];
}) {
  return (
    <Badge
      variant="outline"
      className={`h-auto whitespace-normal py-1 ${status === "APPLIED" ? "border-primary/30 text-primary" : status === "REQUESTED" || status === "RESERVED" ? "border-amber-500/30 text-amber-400" : "text-muted-foreground"}`}
    >
      {REDEMPTION_STATUS_LABELS[status]}
    </Badge>
  );
}
export function Receipt({
  redemption,
  children,
}: {
  redemption: MerchantRedemption;
  children?: ReactNode;
}) {
  return (
    <article className="min-w-0 rounded-xl border border-border bg-background/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">{redemption.benefitTitle}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {redemption.merchantName}
          </p>
        </div>
        <RedemptionStatus status={redemption.status} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Puntos</dt>
          <dd className="font-semibold">{formatPoints(redemption.points)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Valor del beneficio</dt>
          <dd className="font-semibold">{formatCop(redemption.valueCop)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Compra</dt>
          <dd>{formatCop(redemption.purchaseCop)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Pedido</dt>
          <dd className="break-all">{redemption.orderReference}</dd>
        </div>
      </dl>
      <p className="mt-4 break-all text-xs text-muted-foreground">
        Comprobante {redemption.id} ·{" "}
        {formatDate(redemption.appliedAt || redemption.createdAt)}
      </p>
      {(redemption.status === "REQUESTED" ||
        redemption.status === "RESERVED") && (
        <p className="mt-2 text-xs text-amber-400">
          Vence: {formatDate(redemption.expiresAt)}
        </p>
      )}
      {redemption.reason && (
        <p className="mt-2 text-sm text-muted-foreground">
          Motivo: {redemption.reason}
        </p>
      )}
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </article>
  );
}
