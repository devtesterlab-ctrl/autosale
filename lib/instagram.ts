import "server-only";
import { decryptSecret, signHmac } from "@/lib/crypto";
import { prisma, tenantDb } from "@/lib/db";
import { buildVehicleInstagramCaption, INSTAGRAM_CAPTION_MAX_LENGTH } from "@/lib/instagram-caption";
import { getAppOrigin, getTenantOrigin } from "@/lib/site-url";

export const META_GRAPH_VERSION = "v21.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const META_OAUTH_BASE = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;

export const INSTAGRAM_OAUTH_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
] as const;

const MAX_CAROUSEL_ITEMS = 10;
const CONTAINER_POLL_INTERVAL_MS = 2000;
const CONTAINER_POLL_MAX_ATTEMPTS = 25;
const MEDIA_URL_TTL_SECONDS = 30 * 60;

export class InstagramIntegrationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "InstagramIntegrationError";
    this.status = status;
  }
}

interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    error_user_msg?: string;
  };
}

function getMetaCredentials(): { appId: string; appSecret: string } {
  const appId = process.env.META_APP_ID?.trim();
  const appSecret = process.env.META_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    throw new InstagramIntegrationError(
      "Falta configurar META_APP_ID y META_APP_SECRET en el servidor.",
      503,
    );
  }
  return { appId, appSecret };
}

export function resolveMetaRedirectUri(requestOrigin?: string): string {
  const explicit = process.env.META_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const origin = requestOrigin?.replace(/\/+$/, "") || getAppOrigin();
  return `${origin}/api/integrations/instagram/callback`;
}

export function buildInstagramOAuthUrl(params: { state: string; redirectUri: string }): string {
  const { appId } = getMetaCredentials();
  const url = new URL(META_OAUTH_BASE);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  url.searchParams.set("scope", INSTAGRAM_OAUTH_SCOPES.join(","));
  url.searchParams.set("response_type", "code");
  return url.toString();
}

async function fetchMetaJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => ({}))) as T & MetaGraphErrorPayload;

  if (!response.ok || payload.error) {
    const detail =
      payload.error?.error_user_msg ||
      payload.error?.message ||
      `Error HTTP ${response.status} al comunicarse con Meta`;
    throw new InstagramIntegrationError(detail, response.status >= 400 ? response.status : 502);
  }
  return payload;
}

export async function exchangeCodeForLongLivedToken(params: {
  code: string;
  redirectUri: string;
}): Promise<{ accessToken: string; expiresAt: Date }> {
  const { appId, appSecret } = getMetaCredentials();

  const shortUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  shortUrl.searchParams.set("client_id", appId);
  shortUrl.searchParams.set("redirect_uri", params.redirectUri);
  shortUrl.searchParams.set("client_secret", appSecret);
  shortUrl.searchParams.set("code", params.code);

  const shortTokenData = await fetchMetaJson<{ access_token?: string }>(shortUrl.toString());
  if (!shortTokenData.access_token) {
    throw new InstagramIntegrationError("Meta no devolvió el token inicial.", 502);
  }

  const longUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  longUrl.searchParams.set("grant_type", "fb_exchange_token");
  longUrl.searchParams.set("client_id", appId);
  longUrl.searchParams.set("client_secret", appSecret);
  longUrl.searchParams.set("fb_exchange_token", shortTokenData.access_token);

  const longTokenData = await fetchMetaJson<{ access_token?: string; expires_in?: number }>(
    longUrl.toString(),
  );
  if (!longTokenData.access_token) {
    throw new InstagramIntegrationError("No se pudo obtener el token de larga duración.", 502);
  }

  // Meta devuelve expires_in en segundos (~60 días = 5184000s).
  const expiresInSeconds =
    typeof longTokenData.expires_in === "number" && longTokenData.expires_in > 0
      ? longTokenData.expires_in
      : 60 * 24 * 60 * 60;

  return {
    accessToken: longTokenData.access_token,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000),
  };
}

interface MetaAccountsResponse {
  data?: Array<{
    id: string;
    name?: string;
    instagram_business_account?: {
      id: string;
      username?: string;
    };
  }>;
}

export async function fetchConnectedInstagramAccount(accessToken: string): Promise<{
  instagramAccountId: string;
  instagramUsername: string | null;
} | null> {
  const accountsUrl = new URL(`${META_GRAPH_BASE}/me/accounts`);
  accountsUrl.searchParams.set("fields", "id,name,instagram_business_account{id,username}");
  accountsUrl.searchParams.set("access_token", accessToken);

  const accounts = await fetchMetaJson<MetaAccountsResponse>(accountsUrl.toString());
  const pageWithIg = accounts.data?.find((page) => Boolean(page.instagram_business_account?.id));
  const igAccount = pageWithIg?.instagram_business_account;
  if (!igAccount?.id) return null;

  let username = igAccount.username ?? null;
  if (!username) {
    const igUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(igAccount.id)}`);
    igUrl.searchParams.set("fields", "username");
    igUrl.searchParams.set("access_token", accessToken);
    try {
      const profile = await fetchMetaJson<{ username?: string }>(igUrl.toString());
      username = profile.username ?? null;
    } catch {
      username = null;
    }
  }

  return {
    instagramAccountId: igAccount.id,
    instagramUsername: username,
  };
}

/** Firma una URL JPEG compatible con Instagram Graph API para que Meta pueda descargarla sin sesión. */
export function buildSignedInstagramJpegUrl(params: {
  origin: string;
  tenantId: string;
  imageId: string;
}): string {
  const exp = Math.floor(Date.now() / 1000) + MEDIA_URL_TTL_SECONDS;
  const sig = signHmac(`${params.tenantId}:${params.imageId}:${exp}`);
  const base = params.origin.replace(/\/+$/, "");
  return `${base}/api/integrations/instagram/image/${encodeURIComponent(params.imageId)}.jpg?exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

async function postGraphForm(
  path: string,
  fields: Record<string, string>,
): Promise<{ id: string }> {
  const body = new URLSearchParams(fields);
  const data = await fetchMetaJson<{ id?: string }>(`${META_GRAPH_BASE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!data.id) {
    throw new InstagramIntegrationError("Meta no devolvió un ID de recurso.", 502);
  }
  return { id: data.id };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForContainerFinished(containerId: string, accessToken: string): Promise<void> {
  for (let attempt = 0; attempt < CONTAINER_POLL_MAX_ATTEMPTS; attempt += 1) {
    const statusUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(containerId)}`);
    statusUrl.searchParams.set("fields", "status_code,status");
    statusUrl.searchParams.set("access_token", accessToken);

    const status = await fetchMetaJson<{ status_code?: string; status?: string }>(
      statusUrl.toString(),
    );

    if (status.status_code === "FINISHED" || status.status_code === "PUBLISHED") {
      return;
    }
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new InstagramIntegrationError(
        `Meta rechazó la imagen al procesarla (${status.status || status.status_code}).`,
        502,
      );
    }

    await sleep(CONTAINER_POLL_INTERVAL_MS);
  }

  throw new InstagramIntegrationError(
    "Meta tardó demasiado en procesar las imágenes. Probá de nuevo en unos segundos.",
    504,
  );
}

export interface PublishVehicleResult {
  postId: string;
  publishedAt: string;
  username: string | null;
  mediaCount: number;
}

/**
 * Publica un vehículo en el feed de Instagram Business de la agencia usando Meta Graph API v21.0.
 * Soporta foto única o carrusel de 2 a 10 imágenes (convertidas a JPEG vía endpoint firmado).
 */
export async function publishVehicleToInstagram(
  tenantId: string,
  vehicleId: string,
  options?: { caption?: string; appOrigin?: string },
): Promise<PublishVehicleResult> {
  const db = tenantDb(tenantId);

  const [integration, tenant, vehicle] = await Promise.all([
    db.socialIntegration.findFirst({
      select: {
        instagramAccountId: true,
        instagramUsername: true,
        metaAccessToken: true,
        tokenExpiresAt: true,
      },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, slug: true, customDomain: true, plan: true, city: true },
    }),
    db.vehicle.findUnique({
      where: { id: vehicleId },
      select: {
        id: true,
        brand: true,
        model: true,
        version: true,
        year: true,
        mileage: true,
        price: true,
        currency: true,
        transmission: true,
        fuelType: true,
        color: true,
        features: true,
        images: {
          orderBy: [{ isCover: "desc" }, { order: "asc" }],
          take: MAX_CAROUSEL_ITEMS,
          select: { id: true, url: true },
        },
      },
    }),
  ]);

  if (!tenant) {
    throw new InstagramIntegrationError("Agencia no encontrada.", 404);
  }
  if (!vehicle) {
    throw new InstagramIntegrationError("Vehículo no encontrado.", 404);
  }
  if (!integration?.instagramAccountId || !integration.metaAccessToken) {
    throw new InstagramIntegrationError(
      "Todavía no conectaste una cuenta de Instagram Business en Ajustes > Integraciones.",
      400,
    );
  }
  if (integration.tokenExpiresAt && integration.tokenExpiresAt.getTime() <= Date.now()) {
    throw new InstagramIntegrationError(
      "La conexión con Instagram venció. Reconectá tu cuenta en Ajustes > Integraciones.",
      401,
    );
  }
  if (vehicle.images.length === 0) {
    throw new InstagramIntegrationError(
      "El vehículo necesita al menos 1 foto para publicarse en Instagram.",
      400,
    );
  }

  let accessToken: string;
  try {
    accessToken = decryptSecret(integration.metaAccessToken);
  } catch {
    throw new InstagramIntegrationError(
      "No pudimos leer el token de Instagram. Reconectá la cuenta en Ajustes.",
      500,
    );
  }

  const appOrigin = options?.appOrigin?.trim() || getAppOrigin();
  const catalogUrl = `${getTenantOrigin(tenant)}/auto/${vehicle.id}`;
  const rawCaption = options?.caption?.trim();
  const caption = (
    rawCaption ||
    buildVehicleInstagramCaption({
      vehicle: { ...vehicle, price: Number(vehicle.price) },
      tenant,
      catalogUrl,
    })
  ).slice(0, INSTAGRAM_CAPTION_MAX_LENGTH);

  // Todas las imágenes se sirven como JPEG compatible (con extensión .jpg y Content-Type image/jpeg).
  const jpegUrls = vehicle.images.map((image) =>
    buildSignedInstagramJpegUrl({ origin: appOrigin, tenantId, imageId: image.id }),
  );

  const igUserId = encodeURIComponent(integration.instagramAccountId);
  let postId: string;

  if (jpegUrls.length === 1) {
    const container = await postGraphForm(`${igUserId}/media`, {
      image_url: jpegUrls[0],
      caption,
      access_token: accessToken,
    });
    await waitForContainerFinished(container.id, accessToken);
    const published = await postGraphForm(`${igUserId}/media_publish`, {
      creation_id: container.id,
      access_token: accessToken,
    });
    postId = published.id;
  } else {
    const childIds: string[] = [];
    for (const imageUrl of jpegUrls) {
      const child = await postGraphForm(`${igUserId}/media`, {
        image_url: imageUrl,
        is_carousel_item: "true",
        access_token: accessToken,
      });
      childIds.push(child.id);
    }

    await Promise.all(childIds.map((childId) => waitForContainerFinished(childId, accessToken)));

    const carousel = await postGraphForm(`${igUserId}/media`, {
      media_type: "CAROUSEL",
      children: childIds.join(","),
      caption,
      access_token: accessToken,
    });
    await waitForContainerFinished(carousel.id, accessToken);

    const published = await postGraphForm(`${igUserId}/media_publish`, {
      creation_id: carousel.id,
      access_token: accessToken,
    });
    postId = published.id;
  }

  const publishedAt = new Date();
  await db.vehicle.update({
    where: { id: vehicle.id },
    data: {
      instagramPostId: postId,
      instagramPublishedAt: publishedAt,
    },
  });

  return {
    postId,
    publishedAt: publishedAt.toISOString(),
    username: integration.instagramUsername,
    mediaCount: jpegUrls.length,
  };
}
