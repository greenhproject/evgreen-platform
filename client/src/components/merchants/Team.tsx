import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  MERCHANT_ROLE_LABELS,
  type MerchantBranch,
  type MerchantDashboard,
  type MerchantRole,
} from "@shared/merchant-rewards";
import {
  actionClass,
  Empty,
  ErrorNotice,
  Panel,
  SectionTitle,
  SelectField,
  TextField,
} from "./Shared";
import { toast } from "sonner";
import { errorMessage } from "./helpers";
const assignable = ["MANAGER", "CASHIER", "INTEGRATOR"] as const;
export default function Team({
  merchantId,
  members,
  branches,
  onSaved,
}: {
  merchantId: number;
  members: MerchantDashboard["members"];
  branches: MerchantBranch[];
  onSaved: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof assignable)[number]>("CASHIER");
  const [branchId, setBranchId] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const add = trpc.merchantRewards.addMember.useMutation({
    onSuccess: () => {
      toast.success("Miembro agregado");
      setEmail("");
      onSaved();
    },
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await add.mutateAsync({
        merchantId,
        email,
        role,
        branchId: branchId === "all" ? null : Number(branchId),
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div className="space-y-5">
      <Panel>
        <SectionTitle
          title="Tu equipo, con el acceso correcto"
          description="Agrega el correo de una persona que ya tenga cuenta EVGreen. No se envía una invitación ni se cambia su rol personal en la plataforma."
        />
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Correo de su cuenta EVGreen"
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <SelectField
              label="Rol en este comercio"
              value={role}
              onChange={e => setRole(e.target.value as typeof role)}
            >
              {assignable.map(r => (
                <option key={r} value={r}>
                  {MERCHANT_ROLE_LABELS[r]}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Acceso por sucursal"
              value={branchId}
              onChange={e => setBranchId(e.target.value)}
            >
              <option value="all">Todas las sucursales</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          </div>
          <ErrorNotice error={error || add.error} />
          <Button className={actionClass} disabled={add.isPending}>
            {add.isPending ? "Agregando…" : "Agregar miembro"}
          </Button>
        </form>
      </Panel>
      <Panel>
        <SectionTitle
          title="Miembros del comercio"
          description="El propietario no se modifica aquí. El servidor protege al último propietario y evita autoescalamiento."
        />
        <div className="space-y-3">
          {members.length === 0 && (
            <Empty
              title="Sin otros miembros"
              description="Puedes operar solo o agregar a tu equipo."
            />
          )}
          {members.map(member => (
            <MemberRow
              key={`${member.id}-${member.role}-${member.active}`}
              merchantId={merchantId}
              member={member}
              branches={branches}
              onSaved={onSaved}
            />
          ))}
        </div>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            title: "Administrador de tienda",
            text: "Perfil, beneficios, caja y reversos. Puede consultar la integración.",
          },
          {
            title: "Cajero",
            text: "Solicita y confirma canjes autorizados. No administra claves ni reversos.",
          },
          {
            title: "Integrador",
            text: "Configura API, webhook y pruebas. Sin acceso de caja.",
          },
        ].map(item => (
          <div key={item.title} className="rounded-xl border border-border p-4">
            <h3 className="text-sm font-medium">{item.title}</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {item.text}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
function MemberRow({
  merchantId,
  member,
  branches,
  onSaved,
}: {
  merchantId: number;
  member: MerchantDashboard["members"][number];
  branches: MerchantBranch[];
  onSaved: () => void;
}) {
  const [role, setRole] = useState<MerchantRole>(member.role);
  const [branch, setBranch] = useState(String(member.branchId || "all"));
  const [active, setActive] = useState(member.active);
  const update = trpc.merchantRewards.updateMember.useMutation({
    onSuccess: () => {
      toast.success("Acceso actualizado");
      onSaved();
    },
  });
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="mb-3">
        <p className="font-medium">{member.name || "Miembro EVGreen"}</p>
        <p className="break-all text-sm text-muted-foreground">
          {member.email}
        </p>
      </div>
      {member.role === "OWNER" ? (
        <p className="text-sm text-primary">Propietario · acceso protegido</p>
      ) : (
        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto_auto]">
          <SelectField
            label="Rol"
            value={role}
            onChange={e => setRole(e.target.value as MerchantRole)}
          >
            {assignable.map(r => (
              <option key={r} value={r}>
                {MERCHANT_ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Sucursal"
            value={branch}
            onChange={e => setBranch(e.target.value)}
          >
            <option value="all">Todas</option>
            {branches.map(b => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              className="size-5 accent-emerald-500"
              type="checkbox"
              checked={active}
              onChange={e => setActive(e.target.checked)}
            />
            Activo
          </label>
          <Button
            variant="outline"
            className={actionClass}
            disabled={update.isPending}
            onClick={() =>
              update.mutate({
                merchantId,
                memberId: member.id,
                role: role as (typeof assignable)[number],
                branchId: branch === "all" ? null : Number(branch),
                active,
              })
            }
          >
            {update.isPending ? "Guardando…" : "Guardar acceso"}
          </Button>
        </div>
      )}
      <ErrorNotice error={update.error} />
    </div>
  );
}
