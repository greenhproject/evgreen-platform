import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  benefitInput,
  type MerchantBenefit,
  type MerchantBranch,
} from "@shared/merchant-rewards";
import {
  dateTimestamp,
  errorMessage,
  localDateInput,
  parseInteger,
} from "./helpers";
import {
  actionClass,
  ErrorNotice,
  Field,
  SelectField,
  TextField,
} from "./Shared";
import { toast } from "sonner";
export default function BenefitEditor({
  merchantId,
  benefit,
  branches,
  onSaved,
  onCancel,
}: {
  merchantId: number;
  benefit?: MerchantBenefit;
  branches: MerchantBranch[];
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState({
    title: benefit?.title || "",
    description: benefit?.description || "",
    type: benefit?.type || "PRODUCT",
    branchId: String(benefit?.branchId || "all"),
    points: String(benefit?.points ?? ""),
    valueCop: String(benefit?.valueCop ?? 0),
    minPurchaseCop: String(benefit?.minPurchaseCop ?? 0),
    stock: benefit?.stock == null ? "" : String(benefit.stock),
    perUserLimit: String(benefit?.perUserLimit ?? 10),
    startsAt: localDateInput(benefit?.startsAt || null),
    endsAt: localDateInput(benefit?.endsAt || null),
    active: benefit?.active ?? true,
    funding: benefit?.funding || "MERCHANT",
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const save = trpc.merchantRewards.saveBenefit.useMutation({
    onSuccess: () => {
      toast.success("Beneficio guardado");
      onSaved();
    },
  });
  const update = (key: keyof typeof form, value: string | boolean) =>
    setForm(f => ({ ...f, [key]: value }));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLocalError(null);
    try {
      const payload = benefitInput.parse({
        merchantId,
        id: benefit?.id,
        ...form,
        branchId: form.branchId === "all" ? null : Number(form.branchId),
        points: parseInteger(form.points, "Puntos", 1),
        valueCop: parseInteger(form.valueCop, "Valor COP"),
        minPurchaseCop: parseInteger(form.minPurchaseCop, "Compra mínima"),
        stock: form.stock.trim() ? parseInteger(form.stock, "Stock") : null,
        perUserLimit: parseInteger(form.perUserLimit, "Límite por cliente", 1),
        startsAt: dateTimestamp(form.startsAt),
        endsAt: dateTimestamp(form.endsAt),
      });
      await save.mutateAsync(payload);
    } catch (e) {
      setLocalError(
        e instanceof Error && "issues" in e
          ? "Revisa los campos y el rango de fechas del beneficio."
          : errorMessage(e)
      );
    }
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Nombre del beneficio"
          required
          minLength={2}
          maxLength={120}
          value={form.title}
          onChange={e => update("title", e.target.value)}
          placeholder="Ej. Café de especialidad"
        />
        <SelectField
          label="Tipo de beneficio"
          value={form.type}
          onChange={e => update("type", e.target.value)}
        >
          <option value="PRODUCT">Producto</option>
          <option value="DISCOUNT">Descuento</option>
          <option value="MIXED">Producto + descuento</option>
        </SelectField>
        <div className="sm:col-span-2">
          <Field label="Descripción">
            <Textarea
              className="min-h-24"
              value={form.description}
              maxLength={800}
              onChange={e => update("description", e.target.value)}
              placeholder="Explica qué recibe el cliente y cómo se entrega."
            />
          </Field>
        </div>
        <TextField
          label="Puntos necesarios"
          required
          inputMode="numeric"
          value={form.points}
          onChange={e => update("points", e.target.value)}
        />
        <TextField
          label="Valor del beneficio (COP)"
          required
          inputMode="decimal"
          value={form.valueCop}
          onChange={e => update("valueCop", e.target.value)}
          hint="Lo defines tú. No aplicamos una conversión automática de puntos."
        />
        <TextField
          label="Compra mínima (COP)"
          required
          inputMode="decimal"
          value={form.minPurchaseCop}
          onChange={e => update("minPurchaseCop", e.target.value)}
          hint="0 permite canjear sin una compra adicional."
        />
        <TextField
          label="Stock disponible"
          inputMode="numeric"
          value={form.stock}
          onChange={e => update("stock", e.target.value)}
          hint="Vacío: sin límite. 0: agotado."
        />
        <TextField
          label="Límite de canjes por cliente"
          required
          inputMode="numeric"
          value={form.perUserLimit}
          onChange={e => update("perUserLimit", e.target.value)}
        />
        <SelectField
          label="Sucursal"
          value={form.branchId}
          onChange={e => update("branchId", e.target.value)}
        >
          <option value="all">Todas / tienda virtual</option>
          {branches.map(branch => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Disponible desde"
          type="datetime-local"
          value={form.startsAt}
          onChange={e => update("startsAt", e.target.value)}
        />
        <TextField
          label="Disponible hasta"
          type="datetime-local"
          value={form.endsAt}
          onChange={e => update("endsAt", e.target.value)}
        />
        <SelectField
          label="Quién asume el beneficio"
          value={form.funding}
          onChange={e => update("funding", e.target.value)}
        >
          <option value="MERCHANT">Mi comercio</option>
          <option value="EVGREEN">EVGreen · requiere aprobación</option>
        </SelectField>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-4">
          <label
            htmlFor={`benefit-active-${benefit?.id || "new"}`}
            className="text-sm font-medium"
          >
            Beneficio habilitado
          </label>
          <Switch
            id={`benefit-active-${benefit?.id || "new"}`}
            checked={form.active}
            onCheckedChange={checked => update("active", checked)}
          />
        </div>
      </div>
      {form.funding === "EVGREEN" && (
        <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm leading-relaxed text-amber-400">
          Financiación EVGreen pendiente de aprobación explícita. Guardar este
          beneficio no transfiere dinero ni garantiza financiación.
        </p>
      )}
      <ErrorNotice error={localError || save.error} />
      <div className="flex flex-wrap gap-3">
        <Button disabled={save.isPending} className={actionClass} type="submit">
          {save.isPending
            ? "Guardando…"
            : benefit
              ? "Guardar cambios"
              : "Guardar beneficio"}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            className={actionClass}
            disabled={save.isPending}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}
