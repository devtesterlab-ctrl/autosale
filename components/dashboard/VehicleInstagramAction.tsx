"use client";

import { useState } from "react";
import { CheckCircle2, Instagram } from "lucide-react";
import {
  PublishInstagramModal,
  type InstagramConnectionStatus,
  type PublishableVehicle,
} from "@/components/dashboard/PublishInstagramModal";

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Argentina/Buenos_Aires",
});

export function VehicleInstagramAction({
  vehicle: initialVehicle,
  tenantName,
  tenantCity,
  catalogOrigin,
  integration,
}: {
  vehicle: PublishableVehicle;
  tenantName: string;
  tenantCity: string | null;
  catalogOrigin: string;
  integration: InstagramConnectionStatus;
}) {
  const [vehicle, setVehicle] = useState(initialVehicle);
  const [open, setOpen] = useState(false);

  return (
    <>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.04]">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-bold">
            <Instagram className="h-4 w-4" />
            Instagram Feed
          </p>
          {vehicle.instagramPublishedAt ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Publicado el {dateFormatter.format(new Date(vehicle.instagramPublishedAt))}
              {vehicle.instagramPostId ? ` · ID ${vehicle.instagramPostId}` : ""}
            </p>
          ) : (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {vehicle.imageCount === 0
                ? "Guardá al menos 1 foto para poder publicarlo."
                : `Listo para publicar (${Math.min(10, vehicle.imageCount)} ${vehicle.imageCount === 1 ? "foto" : "fotos"}).`}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          <Instagram className="h-4 w-4" />
          Publicar en Instagram
        </button>
      </section>

      {open ? (
        <PublishInstagramModal
          vehicle={vehicle}
          tenantName={tenantName}
          tenantCity={tenantCity}
          catalogOrigin={catalogOrigin}
          integration={integration}
          onPublished={({ postId, publishedAt }) =>
            setVehicle((prev) => ({
              ...prev,
              instagramPostId: postId,
              instagramPublishedAt: publishedAt,
            }))
          }
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
