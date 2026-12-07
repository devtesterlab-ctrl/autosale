import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { invalidateTenantCatalog } from "@/lib/cache";
import { encryptSecret, verifyHmac } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  exchangeCodeForLongLivedToken,
  fetchConnectedInstagramAccount,
  InstagramIntegrationError,
  resolveMetaRedirectUri,
} from "@/lib/instagram";
import { ForbiddenError, getOwnerTenant, UnauthorizedError } from "@/lib/session";

const STATE_COOKIE = "autoventas_ig_oauth_state";

function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url.protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    url.host;
  return `${proto}://${host}`;
}

function redirectSettings(origin: string, query: string): NextResponse {
  const response = NextResponse.redirect(new URL(`/dashboard/settings?${query}#integraciones`, origin));
  response.cookies.delete({ name: STATE_COOKIE, path: "/api/integrations/instagram" });
  return response;
}

function verifyState(state: string, cookieState: string | undefined, expectedTenantId: string): boolean {
  if (!cookieState) return false;
  const left = Buffer.from(state, "utf8");
  const right = Buffer.from(cookieState, "utf8");
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;

  const dot = state.lastIndexOf(".");
  if (dot <= 0) return false;
  const payload = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  if (!verifyHmac(payload, sig)) return false;

  const [tenantId, , expRaw] = payload.split(":");
  const exp = Number(expRaw);
  if (!tenantId || tenantId !== expectedTenantId) return false;
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  return true;
}

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  let ctx: Awaited<ReturnType<typeof getOwnerTenant>>;

  try {
    ctx = await getOwnerTenant();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.redirect(new URL("/login", origin));
    }
    if (error instanceof ForbiddenError) {
      return redirectSettings(origin, "ig_error=forbidden");
    }
    throw error;
  }

  const url = new URL(request.url);
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return redirectSettings(origin, "ig_error=denied");
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieStore = await cookies();
  const cookieState = cookieStore.get(STATE_COOKIE)?.value;

  if (!code || !state || !verifyState(state, cookieState, ctx.tenantId)) {
    return redirectSettings(origin, "ig_error=invalid_state");
  }

  try {
    const redirectUri = resolveMetaRedirectUri(origin);
    const { accessToken, expiresAt } = await exchangeCodeForLongLivedToken({ code, redirectUri });
    const igAccount = await fetchConnectedInstagramAccount(accessToken);

    if (!igAccount) {
      return redirectSettings(origin, "ig_error=no_business_account");
    }

    const encryptedToken = encryptSecret(accessToken);

    await ctx.db.socialIntegration.upsert({
      where: { tenantId: ctx.tenantId },
      create: {
        tenantId: ctx.tenantId,
        instagramAccountId: igAccount.instagramAccountId,
        instagramUsername: igAccount.instagramUsername,
        metaAccessToken: encryptedToken,
        tokenExpiresAt: expiresAt,
      },
      update: {
        instagramAccountId: igAccount.instagramAccountId,
        instagramUsername: igAccount.instagramUsername,
        metaAccessToken: encryptedToken,
        tokenExpiresAt: expiresAt,
      },
    });

    if (!ctx.tenant.instagramHandle && igAccount.instagramUsername) {
      const updatedTenant = await prisma.tenant.update({
        where: { id: ctx.tenantId },
        data: { instagramHandle: `@${igAccount.instagramUsername}` },
        select: { id: true, slug: true, customDomain: true },
      });
      invalidateTenantCatalog(updatedTenant);
    }

    return redirectSettings(origin, "ig_connected=1");
  } catch (error) {
    console.error("[instagram/callback]", error);
    const codeName = error instanceof InstagramIntegrationError && error.status === 503 ? "config" : "oauth";
    return redirectSettings(origin, `ig_error=${codeName}`);
  }
}
