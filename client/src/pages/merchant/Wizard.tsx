import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Globe,
  Store,
  Users,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  MERCHANT_WIZARD_STEPS,
  merchantProfileInput,
  type MerchantDashboard,
} from "@shared/merchant-rewards";
import {
  actionClass,
  ErrorNotice,
  Panel,
  SectionTitle,
} from "@/components/merchants/Shared";
import { ProfileEditor, Branches } from "@/components/merchants/ProfileEditor";
import BenefitEditor from "@/components/merchants/BenefitEditor";
import Team from "@/components/merchants/Team";
import Integration from "@/components/merchants/Integration";
import {
  errorMessage,
  formatCop,
  permissions,
} from "@/components/merchants/helpers";
import { toast } from "sonner";
export default function MerchantWizard({
  dashboard,
  onSaved,
  onClose,
}: {
  dashboard: MerchantDashboard;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { merchant, benefits, branches, members } = dashboard;
  const access = permissions(merchant.role);
  const [step, setStep] = useState(
    Math.max(1, Math.min(6, merchant.wizardStep))
  );
  const [error, setError] = useState<string | null>(null);
  const [conditions, setConditions] = useState(false);
  const progress = trpc.merchantRewards.saveProfile.useMutation({
    onSuccess: onSaved,
  });
  const activate = trpc.merchantRewards.requestActivation.useMutation({
    onSuccess: () => {
      toast.success("Solicitud enviada a revisión administrativa");
      onSaved();
      onClose();
    },
  });
  const profileValid = merchantProfileInput.safeParse({
    ...merchant,
    merchantId: merchant.id,
    wizardStep: step,
  }).success;
  const physical = merchant.type !== "VIRTUAL";
  const virtual = merchant.type !== "PHYSICAL";
  async function move(next: number, close = false) {
    setError(null);
    if (step === 1 && next === 2 && !profileValid) {
      setStep(2);
      return;
    }
    try {
      await progress.mutateAsync({
        merchantId: merchant.id,
        name: merchant.name,
        type: merchant.type,
        taxId: merchant.taxId,
        contactEmail: merchant.contactEmail,
        phone: merchant.phone,
        city: merchant.city,
        address: merchant.address,
        website: merchant.website,
        wizardStep: next,
      });
      setStep(next);
      if (close) {
        toast.success("Avance guardado. Puedes retomarlo después.");
        onClose();
      }
    } catch (e) {
      setError(
        profileValid
          ? errorMessage(e)
          : "Guarda los datos completos del comercio antes de guardar el avance."
      );
    }
  }
  const canNext =
    step === 1 ||
    (step === 2 &&
      profileValid &&
      (!physical || branches.some(b => b.active))) ||
    (step === 3 && benefits.length > 0) ||
    (step === 4 && conditions) ||
    step === 5;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
            Lanzamiento de tu comercio
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            De borrador a aliado EVGreen
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Paso {step} de 6 · {MERCHANT_WIZARD_STEPS[step - 1]}
          </p>
        </div>
        <Button
          variant="outline"
          className={actionClass}
          disabled={progress.isPending}
          onClick={() => void move(step, true)}
        >
          Guardar avance y salir
        </Button>
      </div>
      <ol
        aria-label="Pasos de registro"
        className="grid grid-cols-3 gap-2 lg:grid-cols-6"
      >
        {MERCHANT_WIZARD_STEPS.map((label, index) => (
          <li
            key={label}
            className={`rounded-xl border p-3 text-xs ${index + 1 === step ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}
          >
            <span className="mb-2 flex size-6 items-center justify-center rounded-lg bg-muted font-semibold">
              {index + 1 < step ? <Check className="size-3" /> : index + 1}
            </span>
            <span className="leading-relaxed">{label}</span>
          </li>
        ))}
      </ol>
      {step === 1 && (
        <Panel>
          <SectionTitle
            title="Elige cómo vendes"
            description="Tu comercio puede operar físicamente, virtualmente o en ambos canales. Puedes cambiarlo al completar los datos del siguiente paso."
          />
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                type: "PHYSICAL",
                title: "Tienda física",
                text: "Atiende con caja y QR. Registra tu sucursal.",
                icon: Store,
              },
              {
                type: "VIRTUAL",
                title: "Tienda virtual",
                text: "Conecta tu backend y verifica los cinco escenarios.",
                icon: Globe,
              },
              {
                type: "BOTH",
                title: "Ambos canales",
                text: "Comparte beneficios entre sucursales y tu tienda online.",
                icon: Users,
              },
            ].map(item => (
              <div
                key={item.type}
                className={`rounded-xl border p-5 ${merchant.type === item.type ? "border-primary bg-primary/5" : "border-border"}`}
              >
                <item.icon className="mb-4 size-7 text-primary" />
                <h3 className="font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  {item.text}
                </p>
                {merchant.type === item.type && (
                  <p className="mt-4 text-xs font-medium text-primary">
                    Canal seleccionado al crear
                  </p>
                )}
              </div>
            ))}
          </div>
          <p className="mt-5 text-sm text-muted-foreground">
            El registro crea una membresía de propietario; conserva tu cuenta y
            tus roles actuales en EVGreen.
          </p>
        </Panel>
      )}
      {step === 2 && (
        <div className="space-y-5">
          <Panel>
            <SectionTitle
              title="Datos del comercio"
              description="Estos datos se autoguardan cuando están completos. Usa Guardar datos antes de continuar."
            />
            <ProfileEditor merchant={merchant} step={2} onSaved={onSaved} />
          </Panel>
          {physical && (
            <Branches
              merchantId={merchant.id}
              branches={branches}
              onSaved={onSaved}
            />
          )}
        </div>
      )}
      {step === 3 && (
        <Panel>
          <SectionTitle
            title="Tu primer beneficio"
            description="Define un producto, descuento o una combinación. Sin conversión fija entre puntos y COP."
          />
          {benefits.length > 0 ? (
            <>
              <p className="mb-5 rounded-xl bg-primary/5 p-4 text-sm">
                Ya tienes {benefits.length} beneficio(s). Puedes editar el
                primero o continuar.
              </p>
              <BenefitEditor
                key={benefits[0].id}
                merchantId={merchant.id}
                benefit={benefits[0]}
                branches={branches}
                onSaved={onSaved}
              />
            </>
          ) : (
            <BenefitEditor
              merchantId={merchant.id}
              branches={branches}
              onSaved={onSaved}
            />
          )}
        </Panel>
      )}
      {step === 4 && (
        <Panel>
          <SectionTitle
            title="Condiciones claras, canjes sin sorpresas"
            description="Revisa stock, vigencia, límite por cliente, compra mínima y financiación. Puedes modificarlos en el editor del paso anterior o después, en Beneficios."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {benefits.map(b => (
              <div key={b.id} className="rounded-xl border border-border p-4">
                <h3 className="font-medium">{b.title}</h3>
                <dl className="mt-3 space-y-2 text-sm text-muted-foreground">
                  <div>
                    Valor: {formatCop(b.valueCop)} · {b.points} puntos
                  </div>
                  <div>Compra mínima: {formatCop(b.minPurchaseCop)}</div>
                  <div>
                    Stock: {b.stock ?? "Sin límite"} · Límite por cliente:{" "}
                    {b.perUserLimit}
                  </div>
                  <div>
                    Financiación:{" "}
                    {b.funding === "MERCHANT"
                      ? "Tu comercio"
                      : "EVGreen · pendiente de aprobación explícita"}
                  </div>
                </dl>
              </div>
            ))}
          </div>
          <p className="my-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm leading-relaxed text-amber-400">
            EVGreen no financia ni activa automáticamente. La aprobación
            administrativa de financiación no es una transferencia de dinero.
          </p>
          <label className="flex min-h-12 items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={conditions}
              onChange={e => setConditions(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-emerald-500"
            />
            <span>
              Revisé las condiciones. Cada cliente debe autorizar el canje y el
              comercio confirmar la entrega.
            </span>
          </label>
        </Panel>
      )}
      {step === 5 && (
        <div className="space-y-5">
          {access.team && (
            <Team
              merchantId={merchant.id}
              members={members}
              branches={branches}
              onSaved={onSaved}
            />
          )}
          <Panel>
            <SectionTitle
              title={
                virtual
                  ? "Preparar tu integración"
                  : "Tu tienda física está preparada"
              }
              description={
                virtual
                  ? "En el último paso crea una clave TEST, configura tu webhook y ejecuta las cinco pruebas. No necesitas instalar un conector externo."
                  : "Puedes operar con caja y QR sin webhook. Agregar personas al equipo es opcional."
              }
            />
          </Panel>
        </div>
      )}
      {step === 6 && (
        <div className="space-y-5">
          {virtual && access.integration && <Integration merchant={merchant} />}
          <Panel>
            <CheckCircle2 className="mb-4 size-8 text-primary" />
            <SectionTitle
              title="Solicitar activación"
              description="EVGreen revisará tu perfil, sucursales, beneficios y evidencias de integración cuando correspondan. La solicitud no activa LIVE ni realiza pagos."
            />
            <ul className="mb-5 space-y-2 text-sm text-muted-foreground">
              <li>{profileValid ? "✓" : "—"} Datos completos</li>
              <li>
                {!physical || branches.some(b => b.active) ? "✓" : "—"} Sucursal
                física activa cuando aplica
              </li>
              <li>
                {benefits.length > 0 ? "✓" : "—"} Primer beneficio guardado
              </li>
              <li>
                {virtual
                  ? "El servidor verificará las cinco pruebas y webhook."
                  : "Integración virtual no requerida."}
              </li>
            </ul>
            <ErrorNotice error={activate.error} />
            <Button
              className={actionClass}
              disabled={
                activate.isPending ||
                !access.activate ||
                merchant.status === "PENDING" ||
                merchant.status === "ACTIVE" ||
                !profileValid ||
                benefits.length === 0 ||
                (physical && !branches.some(b => b.active))
              }
              onClick={() => activate.mutate({ merchantId: merchant.id })}
            >
              {activate.isPending
                ? "Enviando…"
                : merchant.status === "PENDING"
                  ? "Pendiente de revisión"
                  : merchant.status === "ACTIVE"
                    ? "Comercio activo"
                    : "Enviar a revisión administrativa"}
            </Button>
          </Panel>
        </div>
      )}
      <ErrorNotice error={error || progress.error} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
        <Button
          variant="outline"
          className={actionClass}
          disabled={step === 1 || progress.isPending}
          onClick={() => {
            setStep(s => s - 1);
            setError(null);
          }}
        >
          <ArrowLeft className="size-4" />
          Anterior
        </Button>
        {step < 6 && (
          <Button
            className={actionClass}
            disabled={!canNext || progress.isPending}
            onClick={() => void move(step + 1)}
          >
            {progress.isPending ? "Guardando…" : "Guardar paso y continuar"}
            <ArrowRight className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
