import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { signHmac } from "@/lib/crypto";
import {
  buildInstagramOAuthUrl,
  InstagramIntegrationError,
  resolveMetaRedirectUri,
} from "@/lib/instagram";
import { ForbiddenError, getOwnerTenant, UnauthorizedError } from "@/lib/session";

const STATE_COOKIE = "autoventas_ig_oauth_state";
const STATE_TTL_SECONDS = 600;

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
      return NextResponse.redirect(new URL("/dashboard/settings?ig_error=forbidden#integraciones", origin));
    }
    throw error;
  }

  try {
    const nonce = randomBytes(16).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS;
    const payload = `${ctx.tenantId}:${nonce}:${exp}`;
    const state = `${payload}.${signHmac(payload)}`;
    const redirectUri = resolveMetaRedirectUri(origin);
    const authUrl = buildInstagramOAuthUrl({ state, redirectUri });

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: STATE_TTL_SECONDS,
      path: "/api/integrations/instagram",
    });
    return response;
  } catch (error) {
    const code = error instanceof InstagramIntegrationError ? "config" : "oauth";
    console.error("[instagram/connect]", error);
    return NextResponse.redirect(
      new URL(`/dashboard/settings?ig_error=${code}#integraciones`, origin),
    );
  }
}
