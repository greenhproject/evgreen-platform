import { Download, ExternalLink, ShieldCheck } from "lucide-react";
import { docsUrl } from "./helpers";
import { actionClass, Panel, SectionTitle } from "./Shared";
export default function IntegrationGuide({ apiBase }: { apiBase?: string }) {
  const origin =
    import.meta.env.VITE_API_URL ||
    (apiBase ? apiBase.replace(/\/api\/merchant-rewards\/v1\/?$/, "") : "");
  return (
    <Panel>
      <SectionTitle
        title="Guía rápida para tu tienda"
        description="API propia, sin instalar conectores externos ni plugins no verificados."
      />
      <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[
          {
            title: "Configura tu comercio",
            text: "Completa datos, beneficios y equipo. Las tiendas físicas deben registrar una sucursal activa.",
          },
          {
            title: "Prueba sin dinero real",
            text: "Crea una clave TEST para tu backend. Usa el cliente DEMO del sandbox, nunca códigos de clientes reales.",
          },
          {
            title: "Solicita, autoriza, confirma",
            text: "Envía una solicitud con referencia e Idempotency-Key estables. El cliente autoriza en EVGreen; después confirma desde caja o API.",
          },
          {
            title: "Conecta tu webhook",
            text: "Guarda una URL HTTPS de tu dominio. Valida firma HMAC y timestamp, deduplica eventId y responde al desafío firmado.",
          },
          {
            title: "Conserva evidencias",
            text: "Ejecuta las cinco pruebas reales. La prueba de webhook debe verificar tu dominio y su respuesta; guardar la URL no basta.",
          },
          {
            title: "Solicita aprobación",
            text: "EVGreen revisa la activación y financiación. Crea una clave LIVE solo cuando tu comercio esté activo.",
          },
        ].map((item, i) => (
          <li key={item.title} className="rounded-xl border border-border p-4">
            <span className="mb-3 flex size-7 items-center justify-center rounded-lg bg-primary/10 text-xs font-semibold text-primary">
              {i + 1}
            </span>
            <h3 className="text-sm font-medium">{item.title}</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {item.text}
            </p>
          </li>
        ))}
      </ol>
      <div className="my-5 flex items-start gap-3 rounded-xl bg-primary/5 p-4">
        <ShieldCheck className="size-5 shrink-0 text-primary" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          Las claves y secretos viven únicamente en el servidor de tu tienda. No
          los pongas en el navegador, aplicaciones públicas, URLs, chats ni
          repositorios. Ningún canje realiza pagos bancarios automáticos.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        {[
          { file: "openapi.json", label: "OpenAPI JSON" },
          { file: "postman.json", label: "Colección Postman" },
          { file: "quickstart.md", label: "Guía Markdown" },
        ].map(doc => (
          <a
            key={doc.file}
            href={docsUrl(doc.file, origin)}
            target="_blank"
            rel="noopener noreferrer"
            download
            className={`${actionClass} inline-flex items-center gap-2 rounded-lg border border-border px-4 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          >
            <Download className="size-4" />
            {doc.label}
            <ExternalLink className="size-3 text-muted-foreground" />
          </a>
        ))}
      </div>
    </Panel>
  );
}
