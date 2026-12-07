"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink, Instagram, Loader2, Unlink } from "lucide-react";

interface InstagramIntegrationCardProps {
  connected: boolean;
  username: string | null;
  accountId: string | null;
  expiresAt: string | null;
  notice?: "connected" | null;
  errorMessage?: string | null;
}

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeZone: "America/Argentina/Buenos_Aires",
});

export function InstagramIntegrationCard({
  connected,
  username,
  accountId,
  expiresAt,
  notice,
  errorMessage,
}: InstagramIntegrationCardProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [localError, setLocalError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);

  const isConnected = connected && !disconnected;
  const expiryDate = expiresAt ? new Date(expiresAt) : null;
  const isExpired = Boolean(expiryDate && expiryDate.getTime() <= Date.now());
  const expiresSoon = Boolean(
    expiryDate && !isExpired && expiryDate.getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000,
  );

  function disconnect() {
    if (!window.confirm("¿Desconectar la cuenta de Instagram de esta agencia?")) return;
    setLocalError(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/integrations/instagram/disconnect", { method: "POST" });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setLocalError(data.error ?? "No pudimos desconectar Instagram.");
          return;
        }
        setDisconnected(true);
        router.refresh();
      } catch {
        setLocalError("Sin conexión al servidor.");
      }
    });
  }

  return (
    <section
      id="integraciones"
      aria-labelledby="integrations-title"
      className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.04]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="integrations-title" className="flex items-center gap-2 font-display text-xl font-semibold">
            <Instagram className="h-5 w-5" /> Integraciones · Instagram Business
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Conectá la cuenta profesional de Instagram de tu agencia para publicar vehículos al feed en 1 clic.
          </p>
        </div>

        {isConnected ? (
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              isExpired
                ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
            }`}
          >
            {isExpired ? "Conexión vencida" : "Conectado"}
          </span>
        ) : null}
      </div>

      {notice === "connected" ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Instagram Business conectado correctamente.
        </p>
      ) : null}

      {errorMessage || localError ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300"
        >
          {localError ?? errorMessage}
        </p>
      ) : null}

      {isConnected ? (
        <div className="space-y-4 rounded-xl border border-neutral-200 p-4 dark:border-white/10">
          <div className="space-y-1">
            <p className="text-sm font-semibold">
              {username ? `@${username.replace(/^@/, "")}` : "Cuenta de Instagram Business"}
            </p>
            {accountId ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">ID de cuenta: {accountId}</p>
            ) : null}
            {expiryDate ? (
              <p
                className={`text-xs font-medium ${
                  isExpired || expiresSoon
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {isExpired
                  ? `El permiso venció el ${dateFormatter.format(expiryDate)}. Reconectá la cuenta para seguir publicando.`
                  : `Token válido hasta el ${dateFormatter.format(expiryDate)}.`}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href="/api/integrations/instagram/connect"
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-50 dark:border-white/20 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <ExternalLink className="h-4 w-4" />
              {isExpired || expiresSoon ? "Reconectar cuenta" : "Cambiar cuenta"}
            </a>
            <button
              type="button"
              disabled={pending}
              onClick={disconnect}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-red-200 px-4 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:hover:bg-red-950/40"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
              Desconectar
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Requiere una cuenta de Instagram Business o Creator vinculada a una Página de Facebook de tu agencia.
          </p>
          <a
            href="/api/integrations/instagram/connect"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            <Instagram className="h-4 w-4" />
            Conectar Instagram Business
          </a>
        </div>
      )}
    </section>
  );
}
