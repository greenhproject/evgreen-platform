import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Play,
  ShieldCheck,
  Webhook,
  XCircle,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  integrationTestKinds,
  type MerchantEnvironment,
  type MerchantProfile,
} from "@shared/merchant-rewards";
import {
  actionClass,
  brandClass,
  Empty,
  ErrorNotice,
  Loading,
  Panel,
  SectionTitle,
  SelectField,
  TextField,
} from "./Shared";
import { errorMessage, formatDate, permissions } from "./helpers";
import IntegrationGuide from "./IntegrationGuide";
import { toast } from "sonner";
const names = {
  AUTH: "Autenticación",
  REDEEM: "Canje autorizado",
  CANCEL: "Cancelación",
  DUPLICATE: "Idempotencia",
  WEBHOOK: "Webhook firmado",
};
export default function Integration({
  merchant,
}: {
  merchant: MerchantProfile;
}) {
  const access = permissions(merchant.role);
  const settings = trpc.merchantIntegration.getSettings.useQuery(
    { merchantId: merchant.id },
    { enabled: access.integration, retry: false }
  );
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<MerchantEnvironment>("TEST");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(
    null
  );
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (settings.data) setUrl(settings.data.webhookUrl || "");
  }, [settings.data?.webhookUrl]);
  const refresh = () => void settings.refetch();
  const create = trpc.merchantIntegration.createKey.useMutation({
    onSuccess: data => {
      setSecret({ title: "Clave API creada", value: data.key });
      setName("");
      refresh();
    },
  });
  const revoke = trpc.merchantIntegration.revokeKey.useMutation({
    onSuccess: () => {
      setRevokeId(null);
      toast.success("Clave revocada");
      refresh();
    },
  });
  const webhook = trpc.merchantIntegration.saveWebhook.useMutation({
    onSuccess: data => {
      if (data.secret)
        setSecret({ title: "Secreto del webhook", value: data.secret });
      toast.success("Webhook configurado. Ejecuta la prueba para verificarlo.");
      refresh();
    },
  });
  const test = trpc.merchantIntegration.runTest.useMutation({
    onSuccess: data => {
      data.success
        ? toast.success(`${names[data.kind]}: verificada`)
        : toast.error(`${names[data.kind]}: revisa el resultado`);
      refresh();
    },
  });
  async function copy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.value);
      toast.success("Copiado al portapapeles");
    } catch {
      toast.error(
        "No se pudo copiar. Selecciona el secreto y cópialo manualmente."
      );
    }
  }
  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await create.mutateAsync({ merchantId: merchant.id, name, environment });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function saveWebhook(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await webhook.mutateAsync({ merchantId: merchant.id, url });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  if (settings.isPending)
    return <Loading text="Cargando configuración de integración…" />;
  if (settings.error)
    return <ErrorNotice error={settings.error} retry={refresh} />;
  const data = settings.data;
  if (!data) return null;
  const verifiedWebhook = data.webhookVerified;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
            Conecta tu operación
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            API e integración
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sandbox seguro primero. Operación LIVE solo tras aprobación.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className="py-2">
            {data.keys.some(k => k.active) ? "Configurada" : "Sin configurar"}
          </Badge>
          <Badge
            variant="outline"
            className={
              data.ready
                ? "border-primary/30 py-2 text-primary"
                : "py-2 text-muted-foreground"
            }
          >
            {data.ready ? "Verificada" : "Por verificar"}
          </Badge>
          <Badge
            variant="outline"
            className={
              merchant.status === "ACTIVE"
                ? "border-primary/30 py-2 text-primary"
                : "py-2 text-muted-foreground"
            }
          >
            {merchant.status === "ACTIVE"
              ? "Comercio activo"
              : "LIVE pendiente"}
          </Badge>
        </div>
      </div>
      <Panel>
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          URL base de la API
        </p>
        <code className="mt-2 block break-all text-sm text-primary">
          {data.apiBase}
        </code>
        <p className="mt-3 text-xs text-muted-foreground">
          No almacenamos credenciales de Shopify, WooCommerce u otras
          plataformas. Integra esta API desde tu backend.
        </p>
      </Panel>
      {!access.integrationEdit && (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          Acceso de consulta. Un propietario o integrador puede administrar
          claves, webhook y pruebas.
        </p>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel>
          <SectionTitle
            title="Claves API"
            description="TEST no utiliza el saldo real de clientes. Las claves LIVE requieren comercio activo."
          />
          {access.integrationEdit && (
            <form className="mb-6 space-y-4" onSubmit={createKey}>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Nombre de la clave"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Backend de mi tienda"
                />
                <SelectField
                  label="Entorno"
                  value={environment}
                  onChange={e =>
                    setEnvironment(e.target.value as MerchantEnvironment)
                  }
                >
                  <option value="TEST">TEST · sandbox</option>
                  <option value="LIVE" disabled={merchant.status !== "ACTIVE"}>
                    LIVE · comercio aprobado
                  </option>
                </SelectField>
              </div>
              <Button
                disabled={
                  create.isPending ||
                  (environment === "LIVE" && merchant.status !== "ACTIVE")
                }
                className={actionClass}
              >
                <KeyRound className="size-4" />
                {create.isPending ? "Creando…" : "Crear clave"}
              </Button>
              <ErrorNotice error={create.error} />
            </form>
          )}
          <div className="space-y-3">
            {data.keys.length === 0 && (
              <Empty
                title="Sin claves todavía"
                description="Crea una clave TEST y guárdala en las variables seguras del backend de tu tienda."
              />
            )}
            {data.keys.map(key => (
              <div key={key.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{key.name}</p>
                    <code className="text-xs text-muted-foreground">
                      {key.prefix}••••
                    </code>
                  </div>
                  <Badge variant="outline">
                    {key.environment} · {key.active ? "Vigente" : "Revocada"}
                  </Badge>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Último uso: {formatDate(key.lastUsedAt)}
                </p>
                {key.active && access.integrationEdit && (
                  <Button
                    variant="outline"
                    className={`${actionClass} mt-3`}
                    onClick={() => setRevokeId(key.id)}
                  >
                    Revocar clave
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Panel>
        <Panel>
          <SectionTitle
            title="Webhook de tu tienda"
            description="URL HTTPS de un dominio que controlas. La verificación real usa un desafío firmado."
          />
          <div className="mb-4 flex flex-wrap gap-2">
            <Badge variant="outline">
              {data.webhookConfigured ? "Configurado" : "No configurado"}
            </Badge>
            <Badge
              variant="outline"
              className={
                verifiedWebhook ? "text-primary" : "text-muted-foreground"
              }
            >
              {verifiedWebhook ? "Verificado" : "No verificado"}
            </Badge>
          </div>
          <form onSubmit={saveWebhook} className="space-y-4">
            <TextField
              label="URL HTTPS del webhook"
              type="url"
              value={url}
              disabled={!access.integrationEdit}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://tu-tienda.com/webhooks/evgreen"
            />
            {access.integrationEdit && (
              <Button disabled={webhook.isPending} className={actionClass}>
                <Webhook className="size-4" />
                {webhook.isPending ? "Guardando…" : "Guardar webhook"}
              </Button>
            )}
            <ErrorNotice error={webhook.error} />
          </form>
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Guardar no equivale a verificar. Si cambia la URL, vuelve a ejecutar
            WEBHOOK. Guardar rota el secreto y reinicia la verificación. Vacía
            la URL para desconectarlo; en una tienda física sin integración es
            opcional.
          </p>
        </Panel>
      </div>
      <Panel>
        <SectionTitle
          title="Pruebas con evidencia"
          description="Cada botón ejecuta una prueba real del servidor en sandbox aislado. Verás resultado, fecha e identificador; no afecta el ledger productivo."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {integrationTestKinds.map(kind => {
            const latest = [...data.tests]
              .filter(t => t.kind === kind)
              .sort((a, b) => b.testedAt - a.testedAt)[0];
            return (
              <article
                key={kind}
                className="rounded-xl border border-border p-4"
              >
                <div className="mb-3 flex items-center gap-2">
                  {latest ? (
                    latest.success ? (
                      <CheckCircle2 className="size-5 text-primary" />
                    ) : (
                      <XCircle className="size-5 text-destructive" />
                    )
                  ) : (
                    <ShieldCheck className="size-5 text-muted-foreground" />
                  )}
                  <h3 className="text-sm font-semibold">{names[kind]}</h3>
                </div>
                <p className="min-h-10 break-words text-xs leading-relaxed text-muted-foreground">
                  {latest?.detail || "Aún no se ha ejecutado esta prueba."}
                </p>
                {latest && (
                  <>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {formatDate(latest.testedAt)}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                      Run: {latest.runId}
                    </p>
                  </>
                )}
                {access.integrationEdit && (
                  <Button
                    variant="outline"
                    className={`${actionClass} mt-4 w-full`}
                    disabled={test.isPending}
                    onClick={() =>
                      test.mutate({ merchantId: merchant.id, kind })
                    }
                  >
                    <Play className="size-4" />
                    {test.isPending && test.variables?.kind === kind
                      ? "Ejecutando…"
                      : `Probar ${kind}`}
                  </Button>
                )}
              </article>
            );
          })}
        </div>
        <ErrorNotice error={test.error || error} />
      </Panel>
      <IntegrationGuide apiBase={data.apiBase} />
      <Dialog
        open={!!secret}
        onOpenChange={open => {
          if (!open) setSecret(null);
        }}
      >
        <DialogContent
          className={`${brandClass} max-h-[90dvh] overflow-y-auto`}
        >
          <DialogHeader>
            <DialogTitle>{secret?.title}</DialogTitle>
            <DialogDescription>
              Se muestra una sola vez. Al cerrar no podrás recuperarlo. Copia y
              guárdalo en un gestor de secretos del servidor de tu tienda.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-400">
            No lo compartas ni lo pegues en código público. Nunca se guarda en
            localStorage o en la URL.
          </p>
          <pre className="whitespace-pre-wrap break-all rounded-xl bg-background p-4 font-mono text-sm">
            <code>{secret?.value}</code>
          </pre>
          <Button className={actionClass} onClick={() => void copy()}>
            <Copy className="size-4" />
            Copiar secreto
          </Button>
          <Button
            variant="outline"
            className={actionClass}
            onClick={() => setSecret(null)}
          >
            Ya lo guardé, cerrar
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={revokeId !== null}
        onOpenChange={open => {
          if (!open && !revoke.isPending) setRevokeId(null);
        }}
      >
        <DialogContent className={brandClass}>
          <DialogHeader>
            <DialogTitle>¿Revocar esta clave?</DialogTitle>
            <DialogDescription>
              La tienda dejará de poder usarla inmediatamente. Esta operación no
              se puede deshacer; puedes crear una nueva.
            </DialogDescription>
          </DialogHeader>
          <ErrorNotice error={revoke.error} />
          <Button
            variant="destructive"
            className={actionClass}
            disabled={revoke.isPending}
            onClick={() => {
              if (revokeId !== null)
                revoke.mutate({ merchantId: merchant.id, keyId: revokeId });
            }}
          >
            {revoke.isPending ? "Revocando…" : "Revocar definitivamente"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
