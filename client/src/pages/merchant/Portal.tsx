import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  ArrowRight,
  Gift,
  Globe,
  Plus,
  ScanLine,
  ShieldCheck,
  Store,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import MerchantLayout from "@/components/MerchantLayout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type MerchantBenefit,
  type MerchantProfile,
} from "@shared/merchant-rewards";
import {
  actionClass,
  brandClass,
  AuthRequired,
  Empty,
  ErrorNotice,
  Loading,
  MerchantStatus,
  Panel,
  Receipt,
  SectionTitle,
  SelectField,
  TextField,
} from "@/components/merchants/Shared";
import {
  formatCop,
  formatPoints,
  parsePortalQuery,
  permissions,
  type MerchantTab,
} from "@/components/merchants/helpers";
import BenefitEditor from "@/components/merchants/BenefitEditor";
import { Branches, ProfileEditor } from "@/components/merchants/ProfileEditor";
import Team from "@/components/merchants/Team";
import Cashier from "@/components/merchants/Cashier";
import Integration from "@/components/merchants/Integration";
import MerchantWizard from "./Wizard";
import RewardsMerchantCard from "@/components/RewardsMerchantCard";
export default function MerchantPortal() {
  const { user, loading } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const selection = parsePortalQuery(search);
  const mine = trpc.merchantRewards.listMine.useQuery(undefined, {
    enabled: !!user,
    retry: false,
  });
  const merchant =
    mine.data?.find(m => m.id === selection.merchantId) || mine.data?.[0];
  const dashboard = trpc.merchantRewards.getDashboard.useQuery(
    { merchantId: merchant?.id || 0 },
    {
      enabled: !!user && !!merchant,
      retry: false,
      refetchInterval: selection.tab === "cashier" ? 4000 : false,
    }
  );
  const current = dashboard.data?.merchant || merchant;
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<MerchantProfile["type"]>("PHYSICAL");
  const [wizard, setWizard] = useState(false);
  const [editBenefit, setEditBenefit] = useState<
    MerchantBenefit | "new" | null
  >(null);
  const pendingCreatedId = useRef<number | null>(null);
  const access = current ? permissions(current.role) : null;
  const allowed = (tab: MerchantTab) =>
    !access ||
    ((tab !== "cashier" || access.cashier) &&
      (tab !== "team" || access.team) &&
      (tab !== "integration" || access.integration) &&
      (tab !== "settings" || access.manage));
  const tab = allowed(selection.tab) ? selection.tab : "overview";
  const go = (nextTab: MerchantTab, id = current?.id) => {
    setWizard(false);
    setEditBenefit(null);
    navigate(`/comercio?tab=${nextTab}${id ? `&merchant=${id}` : ""}`);
  };
  const refresh = () => {
    void mine.refetch();
    void dashboard.refetch();
  };
  const create = trpc.merchantRewards.createMerchant.useMutation({
    onSuccess: m => {
      pendingCreatedId.current = m.id;
      setCreateOpen(false);
      setName("");
      void mine.refetch();
      navigate(`/comercio?tab=overview&merchant=${m.id}`);
      setWizard(true);
    },
  });
  useEffect(() => {
    if (current?.id === pendingCreatedId.current) {
      setWizard(true);
      pendingCreatedId.current = null;
    } else setWizard(false);
    setEditBenefit(null);
  }, [current?.id]);
  if (loading || !user)
    return (
      <div className="min-h-dvh bg-background text-foreground">
        <AuthRequired loading={loading} />
      </div>
    );
  return (
    <MerchantLayout
      merchants={mine.data || []}
      merchant={current}
      tab={tab}
      onTab={next => go(next)}
      onMerchant={id => go("overview", id)}
      onCreate={() => setCreateOpen(true)}
    >
      {mine.isPending && <Loading text="Buscando tus comercios…" />}
      <ErrorNotice error={mine.error} retry={() => void mine.refetch()} />
      {!mine.isPending && !mine.error && !current && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
          <Panel className="border-primary/20">
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
              EVGreen Commerce+
            </p>
            <h1 className="mt-4 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">
              Convierte la energía de tus clientes en nuevas visitas.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              Crea beneficios para la comunidad EVGreen. Opera con QR en tu
              tienda física o conecta tu comercio online, siempre con
              autorización del cliente.
            </p>
            <Button
              className={`${actionClass} mt-7 w-full sm:w-auto`}
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-4" />
              Crear mi comercio
              <ArrowRight className="size-4" />
            </Button>
            <p className="mt-4 text-xs text-muted-foreground">
              Registro en borrador · Conservas tu cuenta · Activación por
              revisión
            </p>
          </Panel>
          <div className="space-y-4">
            {[
              {
                icon: Store,
                title: "Físico, virtual o ambos",
                text: "Una sola operación para tu tienda y tus sucursales.",
              },
              {
                icon: Gift,
                title: "Beneficios que tú defines",
                text: "Productos, descuentos y condiciones sin conversión obligatoria.",
              },
              {
                icon: ShieldCheck,
                title: "Canjes seguros y auditables",
                text: "El cliente autoriza antes de que el comercio confirme.",
              },
            ].map(item => (
              <Panel key={item.title}>
                <item.icon className="mb-3 size-6 text-primary" />
                <h2 className="font-semibold">{item.title}</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {item.text}
                </p>
              </Panel>
            ))}
          </div>
        </div>
      )}
      {current && dashboard.isPending && (
        <Loading text="Cargando tu operación…" />
      )}
      <ErrorNotice
        error={dashboard.error}
        retry={() => void dashboard.refetch()}
      />
      {dashboard.data &&
        current &&
        (wizard && access?.manage ? (
          <MerchantWizard
            key={current.id}
            dashboard={dashboard.data}
            onSaved={refresh}
            onClose={() => setWizard(false)}
          />
        ) : (
          <>
            {tab === "overview" && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
                      Tu operación, en un vistazo
                    </p>
                    <h1 className="mt-2 text-2xl font-semibold tracking-tight">
                      Hola, {current.name}
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {current.type === "PHYSICAL"
                        ? "Tienda física"
                        : current.type === "VIRTUAL"
                          ? "Tienda virtual"
                          : "Física y virtual"}
                      {current.city ? ` · ${current.city}` : ""}
                    </p>
                  </div>
                  <MerchantStatus status={current.status} />
                </div>
                {current.reviewNote && (
                  <Panel>
                    <SectionTitle title="Nota de revisión EVGreen" />
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {current.reviewNote}
                    </p>
                  </Panel>
                )}
                {current.status !== "ACTIVE" && access?.manage && (
                  <Panel className="border-primary/20">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h2 className="font-semibold">
                          {current.status === "PENDING"
                            ? "Tu comercio está en revisión"
                            : "Completa el lanzamiento de tu comercio"}
                        </h2>
                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                          Paso guardado: {current.wizardStep} de 6. La operación
                          LIVE y la financiación EVGreen requieren aprobación
                          administrativa.
                        </p>
                      </div>
                      <Button
                        className={actionClass}
                        onClick={() => setWizard(true)}
                      >
                        {current.status === "PENDING"
                          ? "Ver configuración"
                          : "Retomar asistente"}
                        <ArrowRight className="size-4" />
                      </Button>
                    </div>
                  </Panel>
                )}
                <div className="grid gap-4 sm:grid-cols-3">
                  {[
                    {
                      label: "Canjes confirmados",
                      value: formatPoints(dashboard.data.stats.appliedCount),
                    },
                    {
                      label: "Puntos canjeados",
                      value: formatPoints(dashboard.data.stats.pointsRedeemed),
                    },
                    {
                      label: "Valor de beneficios entregados",
                      value: formatCop(dashboard.data.stats.valueCop),
                    },
                  ].map(stat => (
                    <Panel key={stat.label}>
                      <p className="text-xs text-muted-foreground">
                        {stat.label}
                      </p>
                      <p className="mt-3 break-words text-2xl font-semibold tracking-tight">
                        {stat.value}
                      </p>
                    </Panel>
                  ))}
                </div>
                <div className="grid items-start gap-5 xl:grid-cols-2">
                  <Panel>
                    <SectionTitle title="Próximas acciones" />
                    <div className="space-y-3">
                      {access?.cashier && (
                        <Button
                          variant="outline"
                          className={`${actionClass} w-full justify-between`}
                          onClick={() => go("cashier")}
                        >
                          <span className="flex items-center gap-3">
                            <ScanLine className="size-5 text-primary" />
                            Abrir caja y canjes
                          </span>
                          <ArrowRight className="size-4" />
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        className={`${actionClass} w-full justify-between`}
                        onClick={() => go("benefits")}
                      >
                        <span className="flex items-center gap-3">
                          <Gift className="size-5 text-primary" />
                          Ver beneficios
                        </span>
                        <ArrowRight className="size-4" />
                      </Button>
                      {access?.integration && (
                        <Button
                          variant="outline"
                          className={`${actionClass} w-full justify-between`}
                          onClick={() => go("integration")}
                        >
                          <span className="flex items-center gap-3">
                            <Globe className="size-5 text-primary" />
                            Integración y guía
                          </span>
                          <ArrowRight className="size-4" />
                        </Button>
                      )}
                    </div>
                  </Panel>
                  <Panel>
                    <SectionTitle title="Actividad reciente" />
                    {dashboard.data.redemptions.length === 0 ? (
                      <Empty
                        title="Todo listo para comenzar"
                        description="Los canjes reales aparecerán aquí cuando tu comercio esté activo."
                      />
                    ) : (
                      <div className="space-y-3">
                        {dashboard.data.redemptions.slice(0, 3).map(r => (
                          <Receipt key={r.id} redemption={r} />
                        ))}
                      </div>
                    )}
                  </Panel>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Los valores representan beneficios entregados, no pagos
                  bancarios. No se generan transferencias automáticas.
                </p>
              </div>
            )}
            {tab === "benefits" && (
              <div className="space-y-5">
                <SectionTitle
                  title="Beneficios de tu comercio"
                  description="Controla productos, descuentos, stock, fechas y condiciones. Los cambios no alteran los comprobantes ya emitidos."
                  action={
                    access?.manage && (
                      <Button
                        className={actionClass}
                        onClick={() => setEditBenefit("new")}
                      >
                        <Plus className="size-4" />
                        Nuevo beneficio
                      </Button>
                    )
                  }
                />
                {editBenefit ? (
                  <Panel>
                    <SectionTitle
                      title={
                        editBenefit === "new"
                          ? "Crear beneficio"
                          : "Editar beneficio"
                      }
                    />
                    <BenefitEditor
                      key={editBenefit === "new" ? "new" : editBenefit.id}
                      merchantId={current.id}
                      benefit={editBenefit === "new" ? undefined : editBenefit}
                      branches={dashboard.data.branches}
                      onSaved={() => {
                        setEditBenefit(null);
                        refresh();
                      }}
                      onCancel={() => setEditBenefit(null)}
                    />
                  </Panel>
                ) : dashboard.data.benefits.length === 0 ? (
                  <Empty
                    title="Tu primer beneficio empieza aquí"
                    description="Define qué obtiene el cliente, cuántos puntos necesita y quién asume su valor."
                    action={
                      access?.manage && (
                        <Button
                          className={actionClass}
                          onClick={() => setEditBenefit("new")}
                        >
                          Crear primer beneficio
                        </Button>
                      )
                    }
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {dashboard.data.benefits.map(b => (
                      <RewardsMerchantCard
                        key={b.id}
                        benefit={b}
                        management
                        action={
                          access?.manage && (
                            <Button
                              variant="outline"
                              className={`${actionClass} w-full`}
                              onClick={() => setEditBenefit(b)}
                            >
                              Editar beneficio
                            </Button>
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
            {tab === "cashier" && access?.cashier && (
              <Cashier dashboard={dashboard.data} onSaved={refresh} />
            )}
            {tab === "team" && access?.team && (
              <Team
                merchantId={current.id}
                members={dashboard.data.members}
                branches={dashboard.data.branches}
                onSaved={refresh}
              />
            )}
            {tab === "integration" && access?.integration && (
              <Integration merchant={current} />
            )}
            {tab === "settings" && access?.manage && (
              <div className="space-y-5">
                <Panel>
                  <SectionTitle title="Datos de mi comercio" />
                  <ProfileEditor
                    key={current.id}
                    merchant={current}
                    onSaved={refresh}
                  />
                </Panel>
                <Branches
                  merchantId={current.id}
                  branches={dashboard.data.branches}
                  onSaved={refresh}
                />
                {access.activate && (
                  <Panel>
                    <SectionTitle
                      title="Alta y activación"
                      description="Revisa los seis pasos del lanzamiento. Solo EVGreen puede aprobar una operación LIVE."
                    />
                    <Button
                      variant="outline"
                      className={actionClass}
                      onClick={() => setWizard(true)}
                    >
                      Abrir asistente de lanzamiento
                    </Button>
                  </Panel>
                )}
              </div>
            )}
          </>
        ))}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          className={`${brandClass} max-h-[90dvh] overflow-y-auto`}
        >
          <DialogHeader>
            <DialogTitle>Crear un comercio aliado</DialogTitle>
            <DialogDescription>
              Comenzarás en borrador y serás propietario por membresía. Tu
              cuenta y roles EVGreen no cambian.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-5"
            onSubmit={e => {
              e.preventDefault();
              create.mutate({ name, type });
            }}
          >
            <TextField
              label="Nombre del comercio"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="El nombre de tu tienda"
            />
            <SelectField
              label="Cómo vendes"
              value={type}
              onChange={e => setType(e.target.value as MerchantProfile["type"])}
            >
              <option value="PHYSICAL">Tienda física</option>
              <option value="VIRTUAL">Tienda virtual</option>
              <option value="BOTH">Física y virtual</option>
            </SelectField>
            <ErrorNotice error={create.error} />
            <Button
              disabled={create.isPending}
              className={`${actionClass} w-full`}
            >
              {create.isPending
                ? "Creando borrador…"
                : "Crear y comenzar asistente"}
              <ArrowRight className="size-4" />
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </MerchantLayout>
  );
}
