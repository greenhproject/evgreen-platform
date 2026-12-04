import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Gift, RefreshCw, ShieldCheck, Store } from "lucide-react";
import { Link } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import UserLayout from "@/layouts/UserLayout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { MerchantRedemption } from "@shared/merchant-rewards";
import {
  actionClass,
  brandClass,
  AuthRequired,
  Empty,
  ErrorNotice,
  Loading,
  Panel,
  Receipt,
  SectionTitle,
  TextField,
} from "@/components/merchants/Shared";
import { formatDate, formatPoints } from "@/components/merchants/helpers";
import RewardsMerchantCard from "@/components/RewardsMerchantCard";
import { toast } from "sonner";
export default function Rewards() {
  const { user, loading } = useAuth();
  const [city, setCity] = useState("");
  const [filterCity, setFilterCity] = useState("");
  const [now, setNow] = useState(Date.now());
  const balance = trpc.loyalty.getBalance.useQuery(undefined, {
    enabled: !!user,
    retry: false,
  });
  const catalog = trpc.merchantRewards.catalog.useQuery(
    { city: filterCity || undefined },
    { enabled: !!user, retry: false }
  );
  const history = trpc.merchantRewards.myRedemptions.useQuery(undefined, {
    enabled: !!user,
    retry: false,
    refetchInterval: 4000,
  });
  const [approval, setApproval] = useState<MerchantRedemption | null>(null);
  const card = trpc.merchantRewards.memberCard.useMutation();
  const utils = trpc.useUtils();
  const refreshBalances = () => {
    void balance.refetch();
    void history.refetch();
    void utils.loyalty.getBalance.invalidate();
  };
  const approve = trpc.merchantRewards.approveRedemption.useMutation({
    onSuccess: result => {
      setApproval(null);
      result.status === "RESERVED"
        ? toast.success(
            "Autorizaste el canje. El comercio debe confirmar la entrega."
          )
        : toast.error("No se reservó el canje. Revisa su estado.");
      refreshBalances();
    },
  });
  const cancel = trpc.merchantRewards.cancelRedemption.useMutation({
    onSuccess: () => {
      setApproval(null);
      toast.success("Solicitud rechazada o cancelada");
      refreshBalances();
    },
  });
  const busy = approve.isPending || cancel.isPending;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (card.data && card.data.expiresAt <= now) card.reset();
  }, [now, card.data?.expiresAt]);
  // Card generation is an authenticated mutation, never a code in a URL or an automatic debit.
  const pending = (history.data || []).filter(
    r => r.status === "REQUESTED" || r.status === "RESERVED"
  );
  const selected = approval
    ? history.data?.find(r => r.id === approval.id) || approval
    : null;
  const selectedExpired = !!selected && selected.expiresAt <= now;
  const availableBalance =
    balance.data?.availableBalance ?? card.data?.availableBalance;
  async function copyCode() {
    if (!card.data) return;
    try {
      await navigator.clipboard.writeText(card.data.customerCode);
      toast.success("Código temporal copiado");
    } catch {
      toast.error("Selecciona el código para copiarlo manualmente.");
    }
  }
  return (
    <UserLayout
      title="EVGreen Rewards"
      showBack
      onBack={() => {
        window.history.back();
      }}
    >
      <div
        className={`${brandClass} mx-auto min-w-0 max-w-[1500px] space-y-6 px-4 py-6 [padding-bottom:calc(2rem+env(safe-area-inset-bottom))] sm:px-6`}
      >
        {loading || !user ? (
          <AuthRequired loading={loading} />
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
                  Tu energía tiene recompensa
                </p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                  Más beneficios. Tú tienes el control.
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  Usa tus puntos en comercios aliados. Presenta tu código y
                  autoriza únicamente el beneficio que elegiste.
                </p>
              </div>
              <Link
                href="/comercio"
                className={`${actionClass} inline-flex items-center gap-2 rounded-lg border border-border px-4 text-sm`}
              >
                <Store className="size-4" />
                Soy comercio
              </Link>
            </div>
            {pending.length > 0 && (
              <Panel className="border-amber-500/30 bg-amber-500/5">
                <SectionTitle
                  title={`${pending.length} canje${pending.length > 1 ? "s" : ""} pendiente${pending.length > 1 ? "s" : ""}`}
                  description="Verifica comercio, beneficio, puntos y referencia. Compartir el QR no autoriza un descuento."
                />
                <div className="grid gap-4 md:grid-cols-2">
                  {pending.map(r => (
                    <Receipt key={r.id} redemption={r}>
                      {r.status === "REQUESTED" ? (
                        <Button
                          className={actionClass}
                          disabled={busy || r.expiresAt <= now}
                          onClick={() => setApproval(r)}
                        >
                          Revisar y autorizar
                        </Button>
                      ) : (
                        <p className="text-sm text-primary">
                          Ya autorizaste. El comercio debe confirmar la entrega.
                        </p>
                      )}
                      <Button
                        variant="outline"
                        className={actionClass}
                        disabled={busy}
                        onClick={() => setApproval(r)}
                      >
                        {r.status === "REQUESTED"
                          ? "Rechazar solicitud"
                          : "Cancelar reserva"}
                      </Button>
                    </Receipt>
                  ))}
                </div>
              </Panel>
            )}
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,.9fr)]">
              <Panel className="border-primary/20">
                <div className="flex items-start gap-3">
                  <Gift className="size-7 shrink-0 text-primary" />
                  <div>
                    <h2 className="font-semibold">Tu saldo Rewards</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Los puntos reservados no se pueden gastar otra vez.
                    </p>
                  </div>
                </div>
                {balance.isPending ? (
                  <Loading />
                ) : (
                  <>
                    <p className="mt-6 text-sm text-muted-foreground">
                      Disponibles para usar
                    </p>
                    <p className="mt-1 break-words text-4xl font-semibold tracking-tight">
                      {availableBalance === undefined
                        ? "—"
                        : formatPoints(availableBalance)}{" "}
                      <span className="text-sm font-normal text-muted-foreground">
                        puntos
                      </span>
                    </p>
                    <div className="mt-5 flex flex-wrap gap-5 border-t border-border pt-4 text-xs text-muted-foreground">
                      <span>
                        Saldo total:{" "}
                        {balance.data
                          ? formatPoints(balance.data.balance)
                          : "—"}
                      </span>
                      <span>
                        Reservados:{" "}
                        {balance.data
                          ? formatPoints(
                              Math.max(
                                0,
                                balance.data.balance -
                                  balance.data.availableBalance
                              )
                            )
                          : "—"}
                      </span>
                    </div>
                  </>
                )}
                <ErrorNotice
                  error={balance.error}
                  retry={() => void balance.refetch()}
                />
                <div className="mt-5 flex items-start gap-3 rounded-xl bg-primary/5 p-4">
                  <ShieldCheck className="size-5 shrink-0 text-primary" />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    No usamos tu cédula para gastar puntos. Cada autorización es
                    tuya y cada entrega la confirma el comercio.
                  </p>
                </div>
              </Panel>
              <Panel>
                <SectionTitle
                  title="Tu tarjeta de miembro"
                  description="Genera un código temporal válido por 5 minutos. Solo identifica tu tarjeta; no permite debitar puntos."
                />
                {card.data ? (
                  <>
                    <div className="flex flex-col items-center gap-4 rounded-xl border border-border p-4">
                      <div className="rounded-xl bg-white p-3">
                        <QRCodeSVG
                          value={card.data.customerCode}
                          size={180}
                          level="M"
                          title="Código temporal EVGreen Rewards"
                        />
                      </div>
                      <code className="max-w-full select-all break-all text-center font-mono text-lg font-semibold tracking-wider">
                        {card.data.customerCode}
                      </code>
                      <p role="timer" className="text-xs text-muted-foreground">
                        Vence en{" "}
                        {Math.max(
                          0,
                          Math.ceil((card.data.expiresAt - now) / 1000)
                        )}{" "}
                        s · {formatDate(card.data.expiresAt)}
                      </p>
                      <p className="max-w-full break-all text-center text-xs text-muted-foreground">
                        Miembro:{" "}
                        <span className="select-all font-mono">
                          {card.data.memberCode}
                        </span>
                      </p>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <Button
                        variant="outline"
                        className={actionClass}
                        onClick={() => void copyCode()}
                      >
                        <Copy className="size-4" />
                        Copiar código
                      </Button>
                      <Button
                        className={actionClass}
                        disabled={card.isPending}
                        onClick={() => card.mutate({})}
                      >
                        <RefreshCw className="size-4" />
                        {card.isPending ? "Generando…" : "Renovar código"}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <Empty
                      title="Presenta tu tarjeta sin exponer datos personales"
                      description="Pulsa el botón cuando estés en el comercio o vayas a solicitar el beneficio online."
                    />
                    <Button
                      className={`${actionClass} mt-4 w-full`}
                      disabled={card.isPending}
                      onClick={() => card.mutate({})}
                    >
                      {card.isPending
                        ? "Generando código seguro…"
                        : "Generar mi código temporal"}
                    </Button>
                  </>
                )}
                <ErrorNotice error={card.error} />
              </Panel>
            </div>
            <Tabs defaultValue="catalog" className="min-w-0">
              <TabsList className="mb-4 h-auto min-h-12 w-full justify-start gap-1 sm:w-auto">
                <TabsTrigger className="min-h-11 flex-1" value="catalog">
                  Catálogo de beneficios
                </TabsTrigger>
                <TabsTrigger className="min-h-11 flex-1" value="history">
                  Mis canjes
                </TabsTrigger>
              </TabsList>
              <TabsContent value="catalog" className="space-y-5">
                <Panel>
                  <SectionTitle
                    title="Encuentra tu próximo beneficio"
                    description="Solo aparecen comercios activos y beneficios disponibles con financiación autorizada."
                  />
                  <form
                    className="flex flex-wrap items-end gap-3"
                    onSubmit={e => {
                      e.preventDefault();
                      setFilterCity(city.trim());
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <TextField
                        label="Filtrar por ciudad"
                        value={city}
                        maxLength={100}
                        onChange={e => setCity(e.target.value)}
                        placeholder="Todas las ciudades"
                      />
                    </div>
                    <Button variant="outline" className={actionClass}>
                      Buscar
                    </Button>
                    {filterCity && (
                      <Button
                        type="button"
                        variant="outline"
                        className={actionClass}
                        onClick={() => {
                          setCity("");
                          setFilterCity("");
                        }}
                      >
                        Limpiar
                      </Button>
                    )}
                  </form>
                </Panel>
                <ErrorNotice
                  error={catalog.error}
                  retry={() => void catalog.refetch()}
                />
                {catalog.isPending ? (
                  <Loading text="Buscando beneficios activos…" />
                ) : catalog.data?.length === 0 ? (
                  <Empty
                    title="No hay beneficios disponibles en este momento"
                    description="Prueba otra ciudad o vuelve más tarde. Los comercios se activan después de revisión."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {catalog.data?.map(benefit => (
                      <RewardsMerchantCard
                        key={benefit.id}
                        benefit={benefit}
                        availableBalance={availableBalance}
                        action={
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            Solicítalo al comercio con tu código temporal.
                            Después revisa la solicitud en esta pantalla.
                          </p>
                        }
                      />
                    ))}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="history">
                <Panel>
                  <SectionTitle
                    title="Tu historial de canjes"
                    description="Consulta solicitudes, reservas y comprobantes; un canje queda aplicado cuando el comercio confirma."
                    action={
                      <Button
                        variant="outline"
                        className={actionClass}
                        disabled={history.isFetching}
                        onClick={() => void history.refetch()}
                      >
                        <RefreshCw className="size-4" />
                        Actualizar
                      </Button>
                    }
                  />
                  <ErrorNotice
                    error={history.error}
                    retry={() => void history.refetch()}
                  />
                  {history.isPending ? (
                    <Loading />
                  ) : history.data?.length === 0 ? (
                    <Empty
                      title="Todavía no has canjeado beneficios"
                      description="Explora el catálogo y comparte tu código temporal con el comercio elegido."
                    />
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                      {history.data?.map(r => (
                        <Receipt key={r.id} redemption={r} />
                      ))}
                    </div>
                  )}
                </Panel>
              </TabsContent>
            </Tabs>
            <ErrorNotice error={history.error} />{" "}
            <Dialog
              open={!!selected}
              onOpenChange={open => {
                if (!open && !busy) setApproval(null);
              }}
            >
              <DialogContent
                className={`${brandClass} max-h-[90dvh] overflow-y-auto`}
              >
                <DialogHeader>
                  <DialogTitle>Revisa antes de autorizar</DialogTitle>
                  <DialogDescription>
                    Confirma que este es el comercio y beneficio que elegiste.
                    Autorizar reserva tus puntos; el comercio confirma el canje
                    tras entregar el beneficio.
                  </DialogDescription>
                </DialogHeader>
                {selected && <Receipt redemption={selected} />}
                {selectedExpired && (
                  <ErrorNotice error="Esta solicitud venció. No la autorices; solicita al comercio una nueva." />
                )}
                <ErrorNotice error={approve.error || cancel.error} />
                <div className="grid gap-3 sm:grid-cols-2">
                  {selected?.status === "REQUESTED" && (
                    <Button
                      className={actionClass}
                      disabled={busy || selectedExpired}
                      onClick={() => approve.mutate({ id: selected.id })}
                    >
                      {approve.isPending
                        ? "Autorizando…"
                        : "Autorizar este canje"}
                    </Button>
                  )}
                  {selected &&
                    (selected.status === "REQUESTED" ||
                      selected.status === "RESERVED") && (
                      <Button
                        variant="outline"
                        className={actionClass}
                        disabled={busy}
                        onClick={() =>
                          cancel.mutate({
                            id: selected.id,
                            reason:
                              selected.status === "REQUESTED"
                                ? "Solicitud rechazada por el cliente"
                                : "Reserva cancelada por el cliente",
                          })
                        }
                      >
                        {cancel.isPending
                          ? "Cancelando…"
                          : selected.status === "REQUESTED"
                            ? "Rechazar solicitud"
                            : "Cancelar reserva"}
                      </Button>
                    )}
                </div>
              </DialogContent>
            </Dialog>
          </>
        )}
      </div>
    </UserLayout>
  );
}
