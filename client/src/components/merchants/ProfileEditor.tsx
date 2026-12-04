import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  merchantProfileInput,
  type MerchantBranch,
  type MerchantProfile,
} from "@shared/merchant-rewards";
import {
  actionClass,
  ErrorNotice,
  Panel,
  SectionTitle,
  SelectField,
  TextField,
} from "./Shared";
import { errorMessage } from "./helpers";
import { toast } from "sonner";
export function ProfileEditor({
  merchant,
  step = merchant.wizardStep,
  onSaved,
}: {
  merchant: MerchantProfile;
  step?: number;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: merchant.name,
    type: merchant.type,
    taxId: merchant.taxId,
    contactEmail: merchant.contactEmail,
    phone: merchant.phone,
    city: merchant.city,
    address: merchant.address,
    website: merchant.website,
  });
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState(
    "Los cambios se guardan al completar los datos."
  );
  const save = trpc.merchantRewards.saveProfile.useMutation();
  const saveRef = useRef(save.mutateAsync);
  saveRef.current = save.mutateAsync;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const dirty = useRef(false);
  const saved = useRef(JSON.stringify(form));
  const update = (key: keyof typeof form, value: string) => {
    dirty.current = true;
    setForm(f => ({ ...f, [key]: value }));
    setSaveState("Cambios sin guardar");
  };
  // Only noncritical profile metadata autosaves, and only after schema validation.
  useEffect(() => {
    if (!dirty.current || saved.current === JSON.stringify(form)) return;
    const result = merchantProfileInput.safeParse({
      merchantId: merchant.id,
      ...form,
      wizardStep: step,
    });
    if (!result.success) return;
    let mounted = true;
    const timer = setTimeout(() => {
      setSaveState("Guardando automáticamente…");
      void saveRef
        .current(result.data)
        .then(() => {
          if (mounted) {
            saved.current = JSON.stringify(form);
            setSaveState("Guardado automáticamente");
            setError(null);
            onSavedRef.current();
          }
        })
        .catch(e => {
          if (mounted) {
            setError(errorMessage(e));
            setSaveState("No guardado. Reintenta con el botón Guardar.");
          }
        });
    }, 1200);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [form, merchant.id, step]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = merchantProfileInput.safeParse({
      merchantId: merchant.id,
      ...form,
      wizardStep: step,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map(i => i.message).join(" · "));
      return;
    }
    try {
      await save.mutateAsync(parsed.data);
      saved.current = JSON.stringify(form);
      dirty.current = false;
      setSaveState("Guardado");
      toast.success("Datos del comercio guardados");
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Nombre comercial"
          required
          minLength={2}
          maxLength={120}
          value={form.name}
          onChange={e => update("name", e.target.value)}
        />
        <SelectField
          label="Tipo de tienda"
          value={form.type}
          onChange={e => update("type", e.target.value)}
        >
          <option value="PHYSICAL">Física</option>
          <option value="VIRTUAL">Virtual</option>
          <option value="BOTH">Física y virtual</option>
        </SelectField>
        <TextField
          label="NIT / identificación tributaria del comercio"
          required
          minLength={3}
          maxLength={40}
          value={form.taxId}
          onChange={e => update("taxId", e.target.value)}
        />
        <TextField
          label="Correo de contacto"
          required
          type="email"
          maxLength={254}
          value={form.contactEmail}
          onChange={e => update("contactEmail", e.target.value)}
        />
        <TextField
          label="Teléfono"
          type="tel"
          maxLength={30}
          value={form.phone}
          onChange={e => update("phone", e.target.value)}
        />
        <TextField
          label="Ciudad"
          maxLength={100}
          value={form.city}
          onChange={e => update("city", e.target.value)}
        />
        <TextField
          label="Dirección principal"
          maxLength={240}
          value={form.address}
          onChange={e => update("address", e.target.value)}
        />
        <TextField
          label="Sitio web"
          type="url"
          maxLength={400}
          value={form.website}
          onChange={e => update("website", e.target.value)}
          placeholder="https://tu-tienda.com"
        />
      </div>
      <ErrorNotice error={error || save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={save.isPending} className={actionClass}>
          {save.isPending ? "Guardando…" : "Guardar datos"}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {saveState}
        </span>
      </div>
    </form>
  );
}
export function BranchEditor({
  merchantId,
  branch,
  onSaved,
  onCancel,
}: {
  merchantId: number;
  branch?: MerchantBranch;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState({
    name: branch?.name || "",
    city: branch?.city || "",
    address: branch?.address || "",
    stationId: branch?.stationId ? String(branch.stationId) : "",
    active: branch?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const save = trpc.merchantRewards.saveBranch.useMutation({
    onSuccess: () => {
      toast.success("Sucursal guardada");
      onSaved();
    },
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const stationId = form.stationId.trim() ? Number(form.stationId) : null;
    if (
      stationId !== null &&
      (!Number.isSafeInteger(stationId) || stationId <= 0)
    ) {
      setError("El ID de estación debe ser un entero positivo o quedar vacío.");
      return;
    }
    try {
      await save.mutateAsync({
        merchantId,
        id: branch?.id,
        ...form,
        stationId,
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Nombre de la sucursal"
          value={form.name}
          required
          minLength={2}
          onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
        />
        <TextField
          label="Ciudad de la sucursal"
          value={form.city}
          required
          onChange={e => setForm(f => ({ ...f, city: e.target.value }))}
        />
        <TextField
          label="Dirección de la sucursal"
          value={form.address}
          required
          onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
        />
        <TextField
          label="ID de estación EVGreen (opcional)"
          value={form.stationId}
          inputMode="numeric"
          onChange={e => setForm(f => ({ ...f, stationId: e.target.value }))}
          hint="Vincula solo una estación autorizada para tu comercio."
        />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 accent-emerald-500"
          checked={form.active}
          onChange={e => setForm(f => ({ ...f, active: e.target.checked }))}
        />
        Sucursal activa
      </label>
      <ErrorNotice error={error || save.error} />
      <div className="flex flex-wrap gap-3">
        <Button disabled={save.isPending} className={actionClass}>
          {save.isPending ? "Guardando…" : "Guardar sucursal"}
        </Button>
        {onCancel && (
          <Button
            variant="outline"
            type="button"
            disabled={save.isPending}
            className={actionClass}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}
export function Branches({
  merchantId,
  branches,
  onSaved,
}: {
  merchantId: number;
  branches: MerchantBranch[];
  onSaved: () => void;
}) {
  const [edit, setEdit] = useState<MerchantBranch | "new" | null>(null);
  return (
    <Panel>
      <SectionTitle
        title="Sucursales"
        description="Define dónde se entregan los beneficios físicos."
        action={
          <Button
            variant="outline"
            className={actionClass}
            onClick={() => setEdit("new")}
          >
            Agregar sucursal
          </Button>
        }
      />
      {edit ? (
        <BranchEditor
          key={typeof edit === "string" ? "new" : edit.id}
          merchantId={merchantId}
          branch={typeof edit === "string" ? undefined : edit}
          onSaved={() => {
            setEdit(null);
            onSaved();
          }}
          onCancel={() => setEdit(null)}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {branches.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Aún no hay sucursales. Una tienda física necesita al menos una
              activa.
            </p>
          )}
          {branches.map(branch => (
            <div
              key={branch.id}
              className="rounded-xl border border-border p-4"
            >
              <p className="font-medium">{branch.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {branch.city} · {branch.address}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {branch.active ? "Activa" : "Inactiva"}
                {branch.stationId ? ` · Estación ${branch.stationId}` : ""}
              </p>
              <Button
                variant="outline"
                className={`${actionClass} mt-3`}
                onClick={() => setEdit(branch)}
              >
                Editar
              </Button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
