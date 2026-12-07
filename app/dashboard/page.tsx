import Link from "next/link";
import { AlertTriangle, ArrowRight, Car, Instagram, LogOut, Plus, Users } from "lucide-react";
import { signOut } from "@/auth";
import { ShareCatalog } from "@/components/dashboard/ShareCatalog";
import { ACTIVE_VEHICLE_STATUSES } from "@/lib/plan-config";
import { requireTenant } from "@/lib/session";
import { getTenantOrigin } from "@/lib/site-url";

export default async function DashboardPage() {
  const { tenant, user, db } = await requireTenant();

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const [totalVehicles, activeVehicles, totalLeads, newLeads, dueFollowUps] = await Promise.all([
    db.vehicle.count(),
    db.vehicle.count({ where: { status: { in: [...ACTIVE_VEHICLE_STATUSES] } } }),
    db.lead.count(),
    db.lead.count({ where: { status: "NEW" } }),
    db.lead.count({
      where: {
        status: { notIn: ["WON", "LOST"] },
        nextFollowUp: { lte: endOfToday },
      },
    }),
  ]);

  const origin = getTenantOrigin(tenant);
  const configured = !/localhost/.test(origin);

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {tenant.name} · Plan {tenant.plan}
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Hola, {user.name ?? user.email}
          </h1>
        </div>
        <form action={logout}>
          <button className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-950 dark:border-white/20 dark:bg-[#131722] dark:text-slate-200 dark:hover:bg-white/10">
            <LogOut className="h-3.5 w-3.5" /> Cerrar sesión
          </button>
        </form>
      </header>

      <section aria-label="Acciones rápidas" className="grid gap-3 sm:grid-cols-3">
        <Link
          href="/dashboard/vehicles/new"
          className="flex h-12 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          <Plus className="h-4 w-4" /> Cargar nuevo auto
        </Link>
        <Link
          href="/dashboard/leads"
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-[#131722] dark:text-slate-100 dark:hover:bg-white/10"
        >
          <Users className="h-4 w-4" /> Abrir tablero de leads
        </Link>
        <Link
          href="/dashboard/settings#integraciones"
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-[#131722] dark:text-slate-100 dark:hover:bg-white/10"
        >
          <Instagram className="h-4 w-4" /> Instagram Business
        </Link>
      </section>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Resumen">
        <Link
          href="/dashboard/vehicles"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-slate-300 hover:shadow-md dark:border-white/15 dark:bg-[#131722] dark:hover:border-white/25"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
            <Car className="h-4 w-4" />
            <ArrowRight className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p className="mt-3 font-display text-3xl font-bold text-slate-950 tabular-nums dark:text-white">
            {activeVehicles}
          </p>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Autos publicados ({totalVehicles} total)
          </p>
        </Link>

        <Link
          href="/dashboard/leads"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-slate-300 hover:shadow-md dark:border-white/15 dark:bg-[#131722] dark:hover:border-white/25"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
            <Users className="h-4 w-4" />
            <ArrowRight className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p className="mt-3 font-display text-3xl font-bold text-slate-950 tabular-nums dark:text-white">
            {newLeads}
          </p>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Leads nuevos ({totalLeads} total)
          </p>
        </Link>

        <Link
          href="/dashboard/leads"
          className={`group col-span-2 rounded-2xl border p-5 shadow-xs transition-all hover:shadow-md ${
            dueFollowUps > 0
              ? "border-amber-300 bg-amber-50 dark:border-amber-700/80 dark:bg-amber-950/40"
              : "border-slate-200 bg-white dark:border-white/15 dark:bg-[#131722]"
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${
                dueFollowUps > 0 ? "text-amber-900 dark:text-amber-300" : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <AlertTriangle className="h-4 w-4" /> Seguimientos para hoy
            </span>
            <ArrowRight className="h-4 w-4 text-slate-500 opacity-0 transition-opacity group-hover:opacity-100 dark:text-slate-300" />
          </div>
          <p className="mt-3 font-display text-3xl font-bold text-slate-950 tabular-nums dark:text-white">
            {dueFollowUps}
          </p>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {dueFollowUps > 0 ? "Tenés contactos pendientes de responder hoy" : "Estás al día con todos tus seguimientos"}
          </p>
        </Link>
      </section>

      <ShareCatalog url={origin} agencyName={tenant.name} configured={configured} />
    </main>
  );
}
