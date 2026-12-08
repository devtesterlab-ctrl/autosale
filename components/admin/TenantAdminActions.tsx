"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail, Trash2 } from "lucide-react";
import {
  deleteTenantPermanently,
  sendOwnerPasswordReset,
  setTenantActive,
  setTenantCustomDomain,
  setTenantPlan,
  updateTenantAdminNotes,
} from "@/app/admin/actions";
import { canUseCustomDomain, PLAN_LIMITS, type PlanValue } from "@/lib/plan-config";

interface TenantAdminActionsProps {
  tenantId: string;
  slug: string;
  plan: PlanValue;
  isActive: boolean;
  customDomain: string | null;
  adminNotes: string | null;
  planExpiresAt: string | null;
  hasOwner: boolean;
  isSelf: boolean;
}

type Message = { type: "ok" | "error"; text: string } | null;

const INPUT_CLASS =
  "h-12 w-full border border-neutral-300 bg-white px-3 text-base outline-none focus:ring-4 focus:ring-neutral-900/10 dark:border-white/20 dark:bg-white/5 focus:border-neutral-400 dark:focus:border-white/40 rounded-xl";

export function TenantAdminActions({
  tenantId,
  slug,
  plan,
  isActive,
  customDomain,
  adminNotes: initialNotes,
  planExpiresAt: initialExpiresAt,
  hasOwner,
  isSelf,
}: TenantAdminActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanValue>(plan);
  const [domain, setDomain] = useState(customDomain ?? "");
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [expiresAt, setExpiresAt] = useState(initialExpiresAt ? initialExpiresAt.slice(0, 10) : "");
  const [showDelete, setShowDelete] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState("");

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setMessage({ type: "error", text: result.error ?? "No se pudo completar la acción." });
        return;
      }
      setMessage({ type: "ok", text: success });
      router.refresh();
    });
  }

  function changePlan() {
    if (selectedPlan === plan) return;
    const downgradeNote = canUseCustomDomain(plan) && !canUseCustomDomain(selectedPlan) && customDomain
      ? " Se le va a quitar el dominio propio."
      : "";
    if (!window.confirm(`¿Cambiar el plan de ${PLAN_LIMITS[plan].label} a ${PLAN_LIMITS[selectedPlan].label}?${downgradeNote}`)) return;
    run(() => setTenantPlan({ tenantId, plan: selectedPlan }), "Plan actualizado.");
  }

  function toggleActive() {
    const next = !isActive;
    const text = next
      ? "¿Reactivar esta agencia?"
      : "¿Suspender esta agencia? Su equipo no va a poder ingresar y su catálogo público deja de verse.";
    if (!window.confirm(text)) return;
    run(() => setTenantActive({ tenantId, active: next }), next ? "Agencia reactivada." : "Agencia suspendida.");
  }

  function saveDomain() {
    run(() => setTenantCustomDomain({ tenantId, domain: domain.trim() ? domain.trim() : null }), "Dominio actualizado.");
  }

  function saveNotes() {
    run(
      () =>
        updateTenantAdminNotes({
          tenantId,
          adminNotes: notes.trim() ? notes.trim() : null,
          planExpiresAt: expiresAt ? expiresAt : null,
        }),
      "Notas y vencimiento guardados.",
    );
  }

  function sendReset() {
    if (!window.confirm("¿Enviar un email de recuperación de contraseña al dueño de esta agencia?")) return;
    setMessage(null);
    startTransition(async () => {
      const result = await sendOwnerPasswordReset({ tenantId });
      if (!result.ok) {
        setMessage({ type: "error", text: result.error });
        return;
      }
      setMessage({ type: "ok", text: `Link de recuperación enviado a ${result.data.email}.` });
      router.refresh();
    });
  }

  function deleteForever() {
    setMessage(null);
    startTransition(async () => {
      const result = await deleteTenantPermanently({ tenantId, confirmSlug });
      if (!result.ok) {
        setMessage({ type: "error", text: result.error });
        return;
      }
      router.push("/admin");
      router.refresh();
    });
  }

  return (
    <section className="space-y-6 border border-neutral-200 p-4 dark:border-white/10 rounded-2xl bg-white dark:bg-white/[0.04]" aria-labelledby="admin-actions">
      <h2 id="admin-actions" className="text-xl font-semibold font-display">
        Acciones
      </h2>

      <div className="space-y-2">
        <label htmlFor="plan-select" className="text-sm font-medium">
          Plan
        </label>
        <div className="flex gap-2">
          <select id="plan-select" value={selectedPlan} onChange={(event) => setSelectedPlan(event.target.value as PlanValue)} className={INPUT_CLASS}>
            {(Object.keys(PLAN_LIMITS) as PlanValue[]).map((value) => (
              <option key={value} value={value}>
                {PLAN_LIMITS[value].label} · {PLAN_LIMITS[value].maxActiveVehicles} autos · {PLAN_LIMITS[value].maxUsers} usuario(s)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={changePlan}
            disabled={pending || selectedPlan === plan}
            className="h-12 shrink-0 border border-transparent bg-neutral-900 px-5 font-semibold text-white disabled:opacity-40 dark:border-transparent dark:bg-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors rounded-xl"
          >
            Cambiar
          </button>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Si la agencia ya tiene más autos activos que el límite del nuevo plan, los conserva; solo no puede publicar más.
        </p>
      </div>

      <div className="space-y-2">
        <label htmlFor="domain-input" className="text-sm font-medium">
          Dominio propio
        </label>
        <div className="flex gap-2">
          <input
            id="domain-input"
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
            disabled={!canUseCustomDomain(plan)}
            placeholder={canUseCustomDomain(plan) ? "www.miagencia.com" : "El plan no lo incluye"}
            autoCapitalize="none"
            spellCheck={false}
            className={`${INPUT_CLASS} disabled:opacity-50`}
          />
          <button
            type="button"
            onClick={saveDomain}
            disabled={pending || !canUseCustomDomain(plan) || domain.trim() === (customDomain ?? "")}
            className="h-12 shrink-0 border border-neutral-300 px-5 font-semibold disabled:opacity-40 dark:border-white/20 rounded-xl bg-white dark:bg-white/5"
          >
            Guardar
          </button>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Dejalo vacío y guardá para quitarlo. El DNS del dominio hay que apuntarlo aparte (ver guía de deploy).
        </p>
      </div>

      <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-white/10">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
          Notas internas y vencimiento
        </h3>
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <label className="block space-y-1">
            <span className="text-xs font-medium">Vencimiento del plan</span>
            <input
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">Nota interna (solo visible para admins)</span>
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={1000}
              placeholder="Ej: Pagó transferencia hasta el 15/01..."
              className={INPUT_CLASS}
            />
          </label>
        </div>
        <button
          type="button"
          onClick={saveNotes}
          disabled={pending}
          className="h-11 rounded-xl border border-neutral-300 bg-white px-5 text-sm font-semibold disabled:opacity-40 dark:border-white/20 dark:bg-white/5"
        >
          Guardar notas
        </button>
      </div>

      <div className="space-y-2 border-t border-neutral-200 pt-4 dark:border-white/10">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
          Soporte al dueño
        </h3>
        <button
          type="button"
          onClick={sendReset}
          disabled={pending || !hasOwner}
          className="inline-flex h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 text-sm font-semibold disabled:opacity-40 dark:border-white/20 dark:bg-white/5"
        >
          <Mail className="h-4 w-4" />
          Enviar link de recuperación de contraseña
        </button>
      </div>

      <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-white/10">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={toggleActive}
            disabled={pending || (isActive && isSelf)}
            className={`flex h-12 items-center gap-2 border px-5 font-semibold disabled:opacity-40 ${
              isActive ? "border-red-300 text-red-600 dark:border-red-800" : "border-emerald-700 bg-emerald-600 text-white"
            } rounded-xl`}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isActive ? "Suspender agencia" : "Reactivar agencia"}
          </button>

          {!isActive && !isSelf ? (
            <button
              type="button"
              onClick={() => setShowDelete((prev) => !prev)}
              disabled={pending}
              className="flex h-12 items-center gap-2 rounded-xl border border-red-300 px-5 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 dark:border-red-800 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
              Eliminar agencia definitivamente
            </button>
          ) : null}
        </div>

        {showDelete && !isActive && !isSelf ? (
          <div className="space-y-3 rounded-xl border border-red-300 bg-red-50/80 p-4 dark:border-red-900/60 dark:bg-red-950/40">
            <p className="text-sm font-semibold text-red-800 dark:text-red-200">
              Se van a eliminar todos los usuarios, vehículos, leads y fotos en R2 de esta agencia. Esta acción no se puede deshacer.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={confirmSlug}
                onChange={(event) => setConfirmSlug(event.target.value)}
                placeholder={`Escribí "${slug}" para confirmar`}
                autoCapitalize="none"
                spellCheck={false}
                className={INPUT_CLASS}
              />
              <button
                type="button"
                disabled={pending || confirmSlug.trim().toLowerCase() !== slug.toLowerCase()}
                onClick={deleteForever}
                className="h-12 shrink-0 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
              >
                Confirmar eliminación
              </button>
            </div>
          </div>
        ) : null}

        {isActive && isSelf ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Esta es tu propia agencia: no se puede suspender ni eliminar desde acá.</p>
        ) : null}
      </div>

      {message ? (
        <p role={message.type === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.type === "error" ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}>
          {message.text}
        </p>
      ) : null}
    </section>
  );
}
