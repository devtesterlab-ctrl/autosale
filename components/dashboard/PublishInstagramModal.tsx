"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Instagram, Loader2, RotateCcw, Send, X } from "lucide-react";
import { buildVehicleInstagramCaption, INSTAGRAM_CAPTION_MAX_LENGTH } from "@/lib/instagram-caption";
import { formatPrice } from "@/lib/vehicle-ui";
import type { CurrencyValue, FuelValue, TransmissionValue } from "@/lib/validators/vehicle";

export interface PublishableVehicle {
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
  color?: string | null;
  features?: string[];
  coverUrl: string | null;
  imageCount: number;
  instagramPostId: string | null;
  instagramPublishedAt: string | null;
}

export interface InstagramConnectionStatus {
  connected: boolean;
  username: string | null;
  expired: boolean;
}

interface PublishInstagramModalProps {
  vehicle: PublishableVehicle;
  tenantName: string;
  tenantCity: string | null;
  catalogOrigin: string;
  integration: InstagramConnectionStatus;
  onPublished: (result: { postId: string; publishedAt: string }) => void;
  onClose: () => void;
}

export function PublishInstagramModal({
  vehicle,
  tenantName,
  tenantCity,
  catalogOrigin,
  integration,
  onPublished,
  onClose,
}: PublishInstagramModalProps) {
  const suggestedCaption = useMemo(
    () =>
      buildVehicleInstagramCaption({
        vehicle,
        tenant: { name: tenantName, city: tenantCity },
        catalogUrl: `${catalogOrigin}/auto/${vehicle.id}`,
      }),
    [vehicle, tenantName, tenantCity, catalogOrigin],
  );

  const [caption, setCaption] = useState(suggestedCaption);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedInfo, setPublishedInfo] = useState<{ postId: string; mediaCount: number } | null>(null);

  const mediaCount = Math.min(10, vehicle.imageCount);
  const canPublish = integration.connected && !integration.expired && mediaCount > 0 && !submitting;

  async function handlePublish() {
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch(`/api/vehicles/${encodeURIComponent(vehicle.id)}/publish-instagram`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caption }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        postId?: string;
        publishedAt?: string;
        mediaCount?: number;
        error?: string;
      };

      if (!response.ok || !data.ok || !data.postId || !data.publishedAt) {
        setError(data.error ?? "No pudimos publicar el vehículo en Instagram.");
        return;
      }

      setPublishedInfo({ postId: data.postId, mediaCount: data.mediaCount ?? mediaCount });
      onPublished({ postId: data.postId, publishedAt: data.publishedAt });
    } catch {
      setError("Error de conexión al intentar publicar en Instagram.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ig-publish-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6 dark:bg-[#11131C]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="ig-publish-title" className="flex items-center gap-2 font-display text-xl font-bold">
              <Instagram className="h-5 w-5 shrink-0" />
              Publicar en Instagram
            </h2>
            <p className="truncate text-sm text-neutral-600 dark:text-neutral-400">
              {vehicle.brand} {vehicle.model} {vehicle.year} · {formatPrice(vehicle.price, vehicle.currency)}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-neutral-200 dark:border-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-neutral-200 p-3 dark:border-white/10">
            {vehicle.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={vehicle.coverUrl}
                alt={`${vehicle.brand} ${vehicle.model}`}
                className="h-16 w-20 shrink-0 rounded-xl object-cover"
              />
            ) : (
              <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-xs text-neutral-500 dark:bg-white/5">
                Sin foto
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold">
                {mediaCount === 0
                  ? "Necesitás al menos 1 foto para publicar"
                  : mediaCount === 1
                    ? "Se publicará como foto única"
                    : `Se publicará como carrusel de ${mediaCount} fotos`}
              </p>
              {integration.connected ? (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Cuenta: {integration.username ? `@${integration.username.replace(/^@/, "")}` : "Instagram Business"}
                </p>
              ) : null}
              {vehicle.instagramPublishedAt ? (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Ya fue publicado anteriormente (podés volver a publicarlo si querés).
                </p>
              ) : null}
            </div>
          </div>

          {!integration.connected || integration.expired ? (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-semibold">
                {integration.expired
                  ? "Tu conexión con Instagram venció."
                  : "Todavía no conectaste una cuenta de Instagram Business."}
              </p>
              <Link
                href="/dashboard/settings#integraciones"
                className="inline-flex h-10 items-center rounded-xl bg-neutral-900 px-4 text-xs font-semibold text-white dark:bg-white dark:text-neutral-900"
              >
                Ir a Ajustes &gt; Integraciones
              </Link>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ig-caption-input" className="text-sm font-semibold">
                Copy de la publicación
              </label>
              <button
                type="button"
                onClick={() => setCaption(suggestedCaption)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restaurar sugerido
              </button>
            </div>
            <textarea
              id="ig-caption-input"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              maxLength={INSTAGRAM_CAPTION_MAX_LENGTH}
              rows={9}
              disabled={submitting || Boolean(publishedInfo)}
              className="w-full rounded-2xl border border-neutral-300 bg-white p-3.5 text-sm leading-relaxed outline-none focus:border-neutral-400 focus:ring-4 focus:ring-neutral-900/10 disabled:opacity-60 dark:border-white/20 dark:bg-white/5 dark:focus:border-white/40 dark:focus:ring-white/10"
            />
            <p className="text-right text-xs text-neutral-500 tabular-nums">
              {caption.length} / {INSTAGRAM_CAPTION_MAX_LENGTH}
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}

          {publishedInfo ? (
            <div
              role="status"
              className="space-y-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200"
            >
              <p className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4" />
                Publicado en Instagram ({publishedInfo.mediaCount}{" "}
                {publishedInfo.mediaCount === 1 ? "foto" : "fotos"})
              </p>
              <p className="text-xs opacity-80">ID de publicación: {publishedInfo.postId}</p>
            </div>
          ) : null}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-12 flex-1 rounded-xl border border-neutral-300 text-sm font-semibold dark:border-white/20"
            >
              {publishedInfo ? "Cerrar" : "Cancelar"}
            </button>
            {!publishedInfo ? (
              <button
                type="button"
                disabled={!canPublish}
                onClick={() => void handlePublish()}
                className="flex h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-neutral-900 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {submitting ? "Publicando en Instagram…" : "Confirmar y publicar"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
