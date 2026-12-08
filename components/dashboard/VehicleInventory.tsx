"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Camera, Check, Instagram, Link2, Loader2, Pencil, Plus, Search, Share2, Trash2 } from "lucide-react";
import { deleteVehicle, setVehicleStatus } from "@/app/dashboard/vehicles/actions";
import { InstagramStoryGenerator, type StoryBranding } from "@/components/dashboard/InstagramStoryGenerator";
import {
  PublishInstagramModal,
  type InstagramConnectionStatus,
} from "@/components/dashboard/PublishInstagramModal";
import {
  formatKm,
  formatPrice,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from "@/lib/vehicle-ui";
import {
  STATUS_VALUES,
  type CurrencyValue,
  type FuelValue,
  type StatusValue,
  type TransmissionValue,
} from "@/lib/validators/vehicle";

export interface InventoryVehicle {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  mileage: number;
  price: number;
  currency: CurrencyValue;
  transmission: TransmissionValue;
  fuelType: FuelValue;
  color: string | null;
  features: string[];
  status: StatusValue;
  isFeatured: boolean;
  coverUrl: string | null;
  imageCount: number;
  instagramPostId: string | null;
  instagramPublishedAt: string | null;
}

type Filter = "ALL" | StatusValue;

const FILTER_ORDER: Filter[] = ["ALL", "AVAILABLE", "RESERVED", "SOLD", "PREPARATION"];

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function VehicleInventory({
  vehicles,
  branding,
  catalogOrigin,
  instagramIntegration,
}: {
  vehicles: InventoryVehicle[];
  branding: StoryBranding;
  catalogOrigin: string;
  instagramIntegration: InstagramConnectionStatus;
}) {
  const [items, setItems] = useState<InventoryVehicle[]>(vehicles);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [message, setMessage] = useState<string | null>(null);
  const [storyVehicle, setStoryVehicle] = useState<InventoryVehicle | null>(null);
  const [publishVehicle, setPublishVehicle] = useState<InventoryVehicle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<InventoryVehicle | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => setItems(vehicles), [vehicles]);

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { ALL: items.length, AVAILABLE: 0, RESERVED: 0, SOLD: 0, PREPARATION: 0 };
    for (const item of items) result[item.status] += 1;
    return result;
  }, [items]);

  const visible = useMemo(() => {
    const tokens = normalize(query).split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      if (filter !== "ALL" && item.status !== filter) return false;
      if (tokens.length === 0) return true;
      const haystack = normalize(`${item.brand} ${item.model} ${item.version ?? ""} ${item.year}`);
      return tokens.every((token) => haystack.includes(token));
    });
  }, [items, query, filter]);

  async function copyVehicleLink(id: string) {
    const url = `${catalogOrigin}/auto/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setMessage(`Copiá este link: ${url}`);
    }
  }

  async function changeStatus(id: string, status: StatusValue) {
    const previous = items.find((item) => item.id === id)?.status;
    if (!previous || previous === status) return;

    setMessage(null);
    setItems((current) => current.map((item) => (item.id === id ? { ...item, status } : item)));

    const result = await setVehicleStatus({ id, status });
    if (!result.ok) {
      setItems((current) => current.map((item) => (item.id === id ? { ...item, status: previous } : item)));
      setMessage(result.error);
    }
  }

  async function confirmRemoveVehicle() {
    if (!confirmDelete) return;
    setDeleting(true);
    setMessage(null);
    const result = await deleteVehicle(confirmDelete.id);
    setDeleting(false);

    if (!result.ok) {
      setMessage(result.error);
      setConfirmDelete(null);
      return;
    }
    setItems((current) => current.filter((candidate) => candidate.id !== confirmDelete.id));
    setConfirmDelete(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3">
        <label className="relative flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            type="search"
            placeholder="Buscar marca, modelo o año..."
            className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-4 text-base text-slate-900 shadow-xs outline-none transition-all placeholder:text-slate-500 focus:border-slate-500 focus:ring-4 focus:ring-slate-900/10 dark:border-white/20 dark:bg-[#141416] dark:text-white dark:placeholder:text-slate-400 dark:focus:border-white/40 dark:focus:ring-white/10"
          />
        </label>
        <Link
          href="/dashboard/vehicles/new"
          className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          <Plus className="h-5 w-5" />
          <span className="hidden sm:inline">Nuevo auto</span>
        </Link>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <ul className="flex gap-2">
          {FILTER_ORDER.map((value) => {
            const selected = filter === value;
            return (
              <li key={value}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFilter(value)}
                  className={`h-10 whitespace-nowrap rounded-xl border px-4 text-sm font-semibold transition-all ${
                    selected
                      ? "border-transparent bg-slate-900 text-white shadow-xs dark:bg-white dark:text-slate-900"
                      : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-white/15 dark:bg-[#141416] dark:text-slate-200 dark:hover:border-white/30"
                  }`}
                >
                  {value === "ALL" ? "Todos" : STATUS_LABELS[value]} · {counts[value]}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {message ? (
        <p role="alert" className="rounded-2xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800 dark:border-red-800 dark:bg-red-950/70 dark:text-red-200">
          {message}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-xs dark:border-white/15 dark:bg-[#141416]">
          <p className="text-lg font-semibold text-slate-900 dark:text-white">
            {items.length === 0 ? "Todavía no cargaste autos." : "No hay autos con ese filtro."}
          </p>
          {items.length === 0 ? (
            <Link
              href="/dashboard/vehicles/new"
              className="mt-4 inline-flex h-12 items-center rounded-xl bg-slate-900 px-6 font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Cargar mi primer auto
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => (
            <li
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-xs transition-shadow hover:shadow-md dark:bg-[#141416] ${
                item.status === "SOLD"
                  ? "border-slate-200 opacity-85 dark:border-white/10"
                  : "border-slate-200 dark:border-white/15"
              }`}
            >
              <div className="relative aspect-[4/3] bg-slate-200 dark:bg-slate-800">
                {item.status === "AVAILABLE" || item.status === "RESERVED" ? (
                  <button
                    type="button"
                    onClick={() => void copyVehicleLink(item.id)}
                    aria-label="Copiar link público de este auto"
                    className="absolute bottom-2.5 right-2.5 z-10 flex h-8 items-center gap-1.5 rounded-full bg-white/95 px-3 text-xs font-semibold text-slate-900 shadow-sm backdrop-blur transition active:scale-[0.98] dark:bg-slate-900/90 dark:text-white"
                  >
                    {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Link2 className="h-3.5 w-3.5" />}
                    {copiedId === item.id ? "Copiado" : "Copiar link"}
                  </button>
                ) : null}
                {item.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.coverUrl} alt={`${item.brand} ${item.model}`} loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-600 dark:text-slate-300">Sin fotos</div>
                )}
                <span className={`absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider shadow-xs ${STATUS_BADGE_CLASSES[item.status]}`}>
                  {STATUS_LABELS[item.status]}
                </span>
                <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                  {item.imageCount > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs tabular-nums">
                      <Camera className="h-3 w-3" /> {item.imageCount}
                    </span>
                  ) : null}
                  {item.isFeatured ? (
                    <span className="rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs dark:bg-white dark:text-slate-900">
                      ★ DESTACADO
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-1">
                  <p className="font-display text-lg font-bold leading-tight text-slate-950 dark:text-white">
                    {item.brand} {item.model}
                  </p>
                  {item.version ? <p className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">{item.version}</p> : null}
                  <p className="text-xs font-semibold text-slate-600 tabular-nums dark:text-slate-300">
                    {item.year} · {formatKm(item.mileage)}
                  </p>
                  <p className="pt-1 font-display text-2xl font-bold tracking-tight text-slate-950 tabular-nums dark:text-white">
                    {formatPrice(item.price, item.currency)}
                  </p>
                  {item.instagramPublishedAt ? (
                    <p className="inline-flex items-center gap-1 pt-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <Instagram className="h-3.5 w-3.5" /> Publicado en Instagram
                    </p>
                  ) : null}
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/15 dark:bg-[#1E1E22]">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Estado
                  </span>
                  <select
                    value={item.status}
                    onChange={(event) => void changeStatus(item.id, event.target.value as StatusValue)}
                    aria-label={`Cambiar estado de ${item.brand} ${item.model}`}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 outline-none focus:border-slate-500 dark:border-white/20 dark:bg-[#141416] dark:text-white"
                  >
                    {STATUS_VALUES.map((status) => (
                      <option key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 border-t border-slate-200 bg-slate-50/70 dark:border-white/15 dark:bg-white/[0.02]">
                <Link
                  href={`/dashboard/vehicles/${item.id}/edit`}
                  className="flex h-11 items-center justify-center gap-1.5 border-b border-r border-slate-200 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                >
                  <Pencil className="h-3.5 w-3.5" /> Editar
                </Link>
                <button
                  type="button"
                  onClick={() => setStoryVehicle(item)}
                  className="flex h-11 items-center justify-center gap-1.5 border-b border-slate-200 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                >
                  <Share2 className="h-3.5 w-3.5" /> Historia
                </button>
                <button
                  type="button"
                  onClick={() => setPublishVehicle(item)}
                  className="flex h-11 items-center justify-center gap-1.5 border-r border-slate-200 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                >
                  <Instagram className="h-3.5 w-3.5" /> Publicar en IG
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(item)}
                  className="flex h-11 items-center justify-center gap-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {confirmDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-vehicle-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deleting) setConfirmDelete(null);
          }}
        >
          <div className="w-full max-w-md space-y-4 rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-white/15 dark:bg-[#141416]">
            <h2 id="delete-vehicle-title" className="font-display text-xl font-bold text-slate-950 dark:text-white">
              ¿Eliminar vehículo?
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Vas a eliminar <strong>{confirmDelete.brand} {confirmDelete.model} {confirmDelete.year}</strong> junto con todas sus fotos. Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="h-11 flex-1 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/20 dark:bg-[#1E1E22] dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmRemoveVehicle()}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {storyVehicle ? (
        <InstagramStoryGenerator
          vehicle={storyVehicle}
          branding={branding}
          onClose={() => setStoryVehicle(null)}
        />
      ) : null}
      {publishVehicle ? (
        <PublishInstagramModal
          vehicle={publishVehicle}
          tenantName={branding.name}
          tenantCity={branding.city}
          catalogOrigin={catalogOrigin}
          integration={instagramIntegration}
          onPublished={({ postId, publishedAt }) =>
            setItems((current) =>
              current.map((candidate) =>
                candidate.id === publishVehicle.id
                  ? { ...candidate, instagramPostId: postId, instagramPublishedAt: publishedAt }
                  : candidate,
              ),
            )
          }
          onClose={() => setPublishVehicle(null)}
        />
      ) : null}
    </div>
  );
}
