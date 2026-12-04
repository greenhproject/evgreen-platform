import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { ScanLine, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  type MerchantDashboard,
  type MerchantRedemption,
} from "@shared/merchant-rewards";
import {
  actionClass,
  brandClass,
  Empty,
  ErrorNotice,
  Field,
  Loading,
  Panel,
  Receipt,
  SectionTitle,
  SelectField,
  TextField,
} from "./Shared";
import {
  errorMessage,
  parseInteger,
  permissions,
  stableOrderKey,
  type OrderAttempt,
} from "./helpers";
import { toast } from "sonner";
const QRScanner = lazy(() => import("./QRScanner"));
export default function Cashier({
  dashboard,
  onSaved,
}: {
  dashboard: MerchantDashboard;
  onSaved: () => void;
}) {
  const { merchant, branches, benefits, redemptions } = dashboard;
  const access = permissions(merchant.role);
  const [form, setForm] = useState({
    customerCode: "",
    benefitId: String(benefits.find(b => b.active)?.id || ""),
    branchId: "all",
    purchaseCop: "0",
    orderReference: "",
  });
  const [scanner, setScanner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<{
    redemption: MerchantRedemption;
    kind: "cancel" | "reverse";
  } | null>(null);
  const [reason, setReason] = useState("");
  const attempts = useRef(new Map<string, OrderAttempt>());
  const confirmKeys = useRef(new Map<string, string>());
  const invalidate = () => {
    onSaved();
  };
  const request = trpc.merchantRewards.requestRedemption.useMutation({
    onSuccess: () => {
      toast.success("Solicitud enviada. Espera la autorización del cliente.");
      invalidate();
    },
  });
  const confirm = trpc.merchantRewards.confirmRedemption.useMutation({
    onSuccess: result => {
      if (result.status === "APPLIED")
        toast.success("Canje confirmado. Comprobante disponible.");
      else
        toast.error(
          "La operación no fue aplicada. Revisa el estado del comprobante."
        );
      invalidate();
    },
  });
  const cancel = trpc.merchantRewards.cancelRedemption.useMutation({
    onSuccess: () => {
      setAction(null);
      toast.success("Solicitud cancelada");
      invalidate();
    },
  });
  const reverse = trpc.merchantRewards.reverseRedemption.useMutation({
    onSuccess: () => {
      setAction(null);
      toast.success("Canje reversado");
      invalidate();
    },
  });
  const closeScanner = useCallback(() => setScanner(false), []);
  const scannedCode = useCallback(
    (customerCode: string) => setForm(f => ({ ...f, customerCode })),
    []
  );
  const pending =
    request.isPending ||
    confirm.isPending ||
    cancel.isPending ||
    reverse.isPending;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const payload = {
        merchantId: merchant.id,
        benefitId: Number(form.benefitId),
        branchId: form.branchId === "all" ? null : Number(form.branchId),
        customerCode: form.customerCode.trim(),
        purchaseCop: parseInteger(form.purchaseCop, "Total de compra"),
        orderReference: form.orderReference.trim(),
      };
      const idempotencyKey = stableOrderKey(
        attempts.current,
        payload.orderReference,
        payload
      );
      await request.mutateAsync({ ...payload, idempotencyKey });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function confirmRedemption(redemption: MerchantRedemption) {
    setError(null);
    const key = confirmKeys.current.get(redemption.id) || crypto.randomUUID();
    confirmKeys.current.set(redemption.id, key);
    try {
      await confirm.mutateAsync({
        merchantId: merchant.id,
        id: redemption.id,
        idempotencyKey: key,
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function applyAction() {
    if (!action || !reason.trim()) return;
    setError(null);
    try {
      const input = {
        merchantId: merchant.id,
        id: action.redemption.id,
        reason: reason.trim(),
      };
      if (action.kind === "reverse") await reverse.mutateAsync(input);
      else await cancel.mutateAsync(input);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
          Operación segura
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          Caja y canjes
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          1. Solicita · 2. El cliente autoriza en Rewards · 3. Confirma la
          entrega.
        </p>
      </div>
      {merchant.status !== "ACTIVE" && (
        <ErrorNotice error="Tu comercio no está activo. Puedes configurar beneficios, pero los canjes reales requieren aprobación administrativa." />
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,.9fr)]">
        <Panel>
          <SectionTitle
            title="Nueva solicitud"
            description="Pide el código temporal de Rewards; nunca una cédula. No se descuentan puntos al escanear."
          />
          <form onSubmit={submit} className="space-y-4">
            <TextField
              label="Código temporal del cliente"
              autoComplete="off"
              required
              minLength={5}
              maxLength={100}
              value={form.customerCode}
              onChange={e =>
                setForm(f => ({ ...f, customerCode: e.target.value }))
              }
              placeholder="Código de la tarjeta Rewards"
            />
            <Button
              type="button"
              variant="outline"
              className={`${actionClass} w-full`}
              onClick={() => setScanner(true)}
            >
              <ScanLine className="size-4" /> Escanear QR
            </Button>
            <SelectField
              label="Beneficio solicitado"
              value={form.benefitId}
              required
              onChange={e =>
                setForm(f => ({ ...f, benefitId: e.target.value }))
              }
            >
              <option value="" disabled>
                Selecciona un beneficio
              </option>
              {benefits
                .filter(b => b.active)
                .map(b => (
                  <option key={b.id} value={b.id}>
                    {b.title} · {b.points} puntos
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Sucursal de entrega"
              value={form.branchId}
              onChange={e => setForm(f => ({ ...f, branchId: e.target.value }))}
            >
              <option value="all">Sin sucursal / virtual</option>
              {branches
                .filter(b => b.active)
                .map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </SelectField>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Valor de compra (COP)"
                inputMode="decimal"
                required
                value={form.purchaseCop}
                onChange={e =>
                  setForm(f => ({ ...f, purchaseCop: e.target.value }))
                }
              />
              <TextField
                label="Referencia del pedido"
                required
                maxLength={100}
                value={form.orderReference}
                onChange={e =>
                  setForm(f => ({ ...f, orderReference: e.target.value }))
                }
                placeholder="Ej. POS-2026-001"
                hint="Conserva la misma referencia al reintentar."
              />
            </div>
            <ErrorNotice error={error || request.error || confirm.error} />
            <Button
              disabled={
                pending ||
                merchant.status !== "ACTIVE" ||
                !benefits.some(b => b.active)
              }
              className={`${actionClass} w-full`}
            >
              {request.isPending
                ? "Enviando solicitud…"
                : "Solicitar autorización al cliente"}
            </Button>
          </form>
        </Panel>
        <div className="space-y-4">
          <Panel className="border-primary/20">
            <ShieldCheck className="mb-3 size-7 text-primary" />
            <h3 className="font-medium">La decisión siempre es del cliente</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Solo podrás confirmar un canje con puntos reservados después de su
              aprobación. Una solicitud vencida se debe iniciar de nuevo con un
              código vigente.
            </p>
          </Panel>
          <Panel>
            <SectionTitle title="Solicitudes pendientes" />
            {redemptions.filter(
              r => r.status === "REQUESTED" || r.status === "RESERVED"
            ).length === 0 ? (
              <Empty
                title="Caja al día"
                description="Las solicitudes que necesiten autorización o confirmación aparecerán aquí."
              />
            ) : (
              <div className="space-y-3">
                {redemptions
                  .filter(
                    r => r.status === "REQUESTED" || r.status === "RESERVED"
                  )
                  .map(r => (
                    <Receipt key={r.id} redemption={r}>
                      {r.status === "RESERVED" && (
                        <Button
                          className={actionClass}
                          disabled={pending}
                          onClick={() => void confirmRedemption(r)}
                        >
                          {confirm.isPending
                            ? "Confirmando…"
                            : "Confirmar entrega y canje"}
                        </Button>
                      )}
                      {r.status === "REQUESTED" && (
                        <p className="text-sm text-amber-400">
                          Esperando aprobación en la app del cliente.
                        </p>
                      )}
                      <Button
                        variant="outline"
                        className={actionClass}
                        disabled={pending}
                        onClick={() => {
                          setAction({ redemption: r, kind: "cancel" });
                          setReason("");
                        }}
                      >
                        Cancelar solicitud
                      </Button>
                    </Receipt>
                  ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
      <Panel>
        <SectionTitle
          title="Comprobantes"
          description="Registro de canjes confirmados, cancelados, vencidos y reversados."
        />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {redemptions
            .filter(r => r.status !== "REQUESTED" && r.status !== "RESERVED")
            .map(r => (
              <Receipt key={r.id} redemption={r}>
                {r.status === "APPLIED" && access.reverse && (
                  <Button
                    variant="outline"
                    className={actionClass}
                    disabled={pending}
                    onClick={() => {
                      setAction({ redemption: r, kind: "reverse" });
                      setReason("");
                    }}
                  >
                    Solicitar reverso
                  </Button>
                )}
              </Receipt>
            ))}
          {redemptions.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Todavía no hay operaciones.
            </p>
          )}
        </div>
      </Panel>
      {scanner && (
        <Suspense fallback={<Loading text="Cargando lector QR…" />}>
          <QRScanner onCode={scannedCode} onClose={closeScanner} />
        </Suspense>
      )}
      <Dialog
        open={!!action}
        onOpenChange={open => {
          if (!open && !pending) setAction(null);
        }}
      >
        <DialogContent
          className={`${brandClass} max-h-[90dvh] overflow-y-auto`}
        >
          <DialogHeader>
            <DialogTitle>
              {action?.kind === "reverse"
                ? "Reversar canje confirmado"
                : "Cancelar solicitud"}
            </DialogTitle>
            <DialogDescription>
              {action?.kind === "reverse"
                ? "El servidor restituye los puntos y el stock una sola vez, dejando un registro auditable. Esto no realiza una transferencia bancaria."
                : "Cancela la operación y libera cualquier reserva de puntos."}
            </DialogDescription>
          </DialogHeader>
          {action && <Receipt redemption={action.redemption} />}
          <Field label="Motivo obligatorio">
            <Textarea
              value={reason}
              maxLength={300}
              onChange={e => setReason(e.target.value)}
            />
          </Field>
          <ErrorNotice error={error || cancel.error || reverse.error} />
          <Button
            variant={action?.kind === "reverse" ? "destructive" : "default"}
            className={actionClass}
            disabled={pending || reason.trim().length < 3}
            onClick={() => void applyAction()}
          >
            {pending
              ? "Procesando…"
              : action?.kind === "reverse"
                ? "Confirmar reverso"
                : "Confirmar cancelación"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
