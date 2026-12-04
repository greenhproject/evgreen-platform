import { useState } from "react";
import {
  Building2,
  CheckCircle2,
  Clock3,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MERCHANT_STATUS_LABELS,
  type MerchantProfile,
} from "@shared/merchant-rewards";
import {
  actionClass,
  brandClass,
  Empty,
  ErrorNotice,
  Field,
  Loading,
  MerchantStatus,
  Panel,
  SectionTitle,
  SelectField,
  TextField,
} from "@/components/merchants/Shared";
import { formatDate } from "@/components/merchants/helpers";
import { toast } from "sonner";
export default function Merchants() {
  const { user, loading } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<MerchantProfile | null>(null);
  const [status, setStatus] = useState<"ACTIVE" | "SUSPENDED" | "DRAFT">(
    "ACTIVE"
  );
  const [note, setNote] = useState("");
  const [funding, setFunding] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const list = trpc.merchantRewards.adminList.useQuery(undefined, {
    enabled: user?.role === "admin",
    retry: false,
  });
  const review = trpc.merchantRewards.adminReview.useMutation({
    onSuccess: () => {
      setSelected(null);
      toast.success(
        "Revisión administrativa guardada. No se realizó ninguna transferencia."
      );
      void list.refetch();
    },
  });
  const merchants = list.data || [];
  const filtered = merchants.filter(
    m =>
      (filter === "all" || m.status === filter) &&
      `${m.name} ${m.taxId} ${m.contactEmail} ${m.city}`
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  function openReview(merchant: MerchantProfile) {
    setSelected(merchant);
    setStatus(
      merchant.status === "SUSPENDED"
        ? "SUSPENDED"
        : merchant.status === "DRAFT"
          ? "DRAFT"
          : "ACTIVE"
    );
    setNote(merchant.reviewNote || "");
    setFunding(false);
    setConfirmed(false);
    review.reset();
  }
  if (loading) return <Loading text="Verificando acceso administrativo…" />;
  if (user?.role !== "admin")
    return (
      <ErrorNotice error="La revisión de comercios requiere acceso administrativo EVGreen." />
    );
  return (
    <div
      className={`${brandClass} min-w-0 space-y-6 [padding-bottom:env(safe-area-inset-bottom)]`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
            EVGreen Commerce+
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Comercios aliados
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Revisa altas, operación LIVE y financiación. La aprobación no cambia
            los roles personales de los miembros ni genera pagos automáticos.
          </p>
        </div>
        <Button
          variant="outline"
          className={actionClass}
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
        >
          <RefreshCw className="size-4" />
          Actualizar
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            title: "Pendientes de revisión",
            value: merchants.filter(m => m.status === "PENDING").length,
            icon: Clock3,
          },
          {
            title: "Comercios activos",
            value: merchants.filter(m => m.status === "ACTIVE").length,
            icon: CheckCircle2,
          },
          {
            title: "Borradores y suspendidos",
            value: merchants.filter(
              m => m.status === "DRAFT" || m.status === "SUSPENDED"
            ).length,
            icon: Building2,
          },
        ].map(item => (
          <Panel key={item.title}>
            <div className="flex items-start justify-between gap-4">
              <p className="text-xs text-muted-foreground">{item.title}</p>
              <item.icon className="size-5 text-primary" />
            </div>
            <p className="mt-3 text-3xl font-semibold">{item.value}</p>
          </Panel>
        ))}
      </div>
      <Panel>
        <SectionTitle
          title="Cola de comercios"
          description="Abre una revisión para aprobar, suspender o devolver a borrador, dejando una nota obligatoria."
        />
        <div className="mb-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
          <TextField
            label="Buscar comercio"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Nombre, NIT, correo o ciudad"
          />
          <SelectField
            label="Estado"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          >
            <option value="all">Todos</option>
            {Object.entries(MERCHANT_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
        {list.isPending ? (
          <Loading text="Cargando cola de revisión…" />
        ) : filtered.length === 0 ? (
          <Empty
            title="No hay comercios en esta vista"
            description="Cambia los filtros o actualiza para consultar solicitudes recientes."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map(merchant => (
              <article
                key={merchant.id}
                className="flex min-w-0 flex-col rounded-xl border border-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words font-semibold">
                    {merchant.name}
                  </h2>
                  <MerchantStatus status={merchant.status} />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {merchant.type === "PHYSICAL"
                    ? "Física"
                    : merchant.type === "VIRTUAL"
                      ? "Virtual"
                      : "Física y virtual"}{" "}
                  · {merchant.city || "Ciudad sin completar"}
                </p>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="break-all">
                    <dt className="text-xs text-muted-foreground">
                      Identificación tributaria
                    </dt>
                    <dd>{merchant.taxId || "Sin completar"}</dd>
                  </div>
                  <div className="break-all">
                    <dt className="text-xs text-muted-foreground">Contacto</dt>
                    <dd>{merchant.contactEmail || "Sin completar"}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">
                  Paso {merchant.wizardStep}/6 · Registro{" "}
                  {formatDate(merchant.createdAt)}
                </p>
                {merchant.reviewNote && (
                  <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                    Nota: {merchant.reviewNote}
                  </p>
                )}
                <Button
                  variant={
                    merchant.status === "PENDING" ? "default" : "outline"
                  }
                  className={`${actionClass} mt-5 w-full`}
                  onClick={() => openReview(merchant)}
                >
                  Revisar comercio
                </Button>
              </article>
            ))}
          </div>
        )}
      </Panel>
      <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
        <ShieldCheck className="size-5 shrink-0 text-primary" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          El servidor valida perfil, sucursales, beneficio y pruebas virtuales
          antes de activar. Las obligaciones de financiación se reportan, pero
          esta pantalla no mueve dinero.
        </p>
      </div>
      <Dialog
        open={!!selected}
        onOpenChange={open => {
          if (!open && !review.isPending) setSelected(null);
        }}
      >
        <DialogContent
          className={`${brandClass} max-h-[90dvh] max-w-2xl overflow-y-auto`}
        >
          <DialogHeader>
            <DialogTitle>Revisar {selected?.name}</DialogTitle>
            <DialogDescription>
              La decisión se guarda con nota administrativa. ACTIVE habilita
              operación LIVE únicamente después de las validaciones del
              servidor.
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="grid gap-3 rounded-xl border border-border p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">
                  Canal y progreso
                </p>
                <p>
                  {selected.type === "PHYSICAL"
                    ? "Física"
                    : selected.type === "VIRTUAL"
                      ? "Virtual"
                      : "Ambos canales"}{" "}
                  · Paso {selected.wizardStep}/6
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">NIT</p>
                <p className="break-all">{selected.taxId || "Sin completar"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Contacto</p>
                <p className="break-all">{selected.contactEmail}</p>
                <p>{selected.phone}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Ubicación</p>
                <p>
                  {selected.city} · {selected.address}
                </p>
              </div>
              {selected.website && (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">
                    Sitio web declarado
                  </p>
                  <p className="break-all">{selected.website}</p>
                </div>
              )}
            </div>
          )}
          <SelectField
            label="Decisión administrativa"
            value={status}
            onChange={e => setStatus(e.target.value as typeof status)}
          >
            <option value="ACTIVE">Aprobar y activar</option>
            <option value="SUSPENDED">Suspender operación</option>
            <option value="DRAFT">Devolver a borrador</option>
          </SelectField>
          <Field label="Nota de revisión obligatoria">
            <Textarea
              minLength={3}
              maxLength={1000}
              required
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Indica la revisión realizada y el motivo de la decisión."
            />
          </Field>
          <label className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-emerald-500"
              checked={funding}
              onChange={e => {
                setFunding(e.target.checked);
                setConfirmed(false);
              }}
            />
            <span>
              <strong className="block">
                Aprobar financiación EVGreen explícitamente
              </strong>
              <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">
                Esta selección se aplica a los beneficios del comercio que
                solicitan financiación EVGreen. Desmarcada: financiación no
                aprobada. No implica transferencia bancaria ni pago automático.
              </span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-emerald-500"
              checked={confirmed}
              onChange={e => setConfirmed(e.target.checked)}
            />
            <span>
              Confirmo la decisión y el estado de financiación seleccionado para
              este comercio.
            </span>
          </label>
          <ErrorNotice error={review.error} />
          <Button
            variant={status === "SUSPENDED" ? "destructive" : "default"}
            className={actionClass}
            disabled={review.isPending || note.trim().length < 3 || !confirmed}
            onClick={() => {
              if (selected)
                review.mutate({
                  merchantId: selected.id,
                  status,
                  reviewNote: note.trim(),
                  fundingApproved: funding,
                });
            }}
          >
            {review.isPending
              ? "Guardando revisión…"
              : "Guardar decisión administrativa"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
