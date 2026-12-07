import assert from "node:assert/strict";
import test from "node:test";
import { authConfig } from "../auth.config";
import { decryptSecret, encryptSecret, signHmac, verifyHmac } from "../lib/crypto";
import { buildVehicleInstagramCaption, INSTAGRAM_CAPTION_MAX_LENGTH } from "../lib/instagram-caption";
import {
  buildInstagramOAuthUrl,
  buildSignedInstagramJpegUrl,
  exchangeCodeForLongLivedToken,
  fetchConnectedInstagramAccount,
} from "../lib/instagram";

test("encryptSecret and decryptSecret roundtrip with ENCRYPTION_KEY", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const token = "EAAGm0PX4ZCpsBAFakeToken123456789";
  const encrypted = encryptSecret(token);

  assert.notEqual(encrypted, token);
  assert.ok(encrypted.startsWith("v1:"));
  assert.equal(decryptSecret(encrypted), token);

  // Tampered ciphertext must fail GCM authentication
  const parts = encrypted.split(":");
  const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:AAAA${parts[3].slice(4)}`;
  assert.throws(() => decryptSecret(tampered));
});

test("signHmac and verifyHmac validate and reject tampered payloads", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const payload = "tenant_1:img_1:9999999999";
  const sig = signHmac(payload);
  assert.equal(verifyHmac(payload, sig), true);
  assert.equal(verifyHmac("tenant_2:img_1:9999999999", sig), false);
});

test("buildVehicleInstagramCaption formats specs, catalog link, and respects max length", () => {
  const caption = buildVehicleInstagramCaption({
    vehicle: {
      brand: "Toyota",
      model: "Corolla",
      version: "SEG 2.0 CVT",
      year: 2022,
      mileage: 38000,
      price: 24500,
      currency: "USD",
      transmission: "AUTOMATIC",
      fuelType: "NAFTA",
      color: "Blanco perlado",
      features: ["CarPlay", "Cámara retroceso", "Cuero", "Control crucero", "Extra 5"],
    },
    tenant: { name: "Palermo Autos", city: "CABA" },
    catalogUrl: "https://palermo-autos.autoventas.app/auto/veh123",
  });

  assert.ok(caption.includes("Toyota Corolla SEG 2.0 CVT (2022)"));
  assert.ok(caption.includes("USD"));
  assert.ok(caption.includes("38.000 km"));
  assert.ok(caption.includes("Automática"));
  assert.ok(caption.includes("https://palermo-autos.autoventas.app/auto/veh123"));
  assert.ok(caption.includes("#Toyota"));
  assert.ok(caption.length <= INSTAGRAM_CAPTION_MAX_LENGTH);
});

test("buildInstagramOAuthUrl includes all required scopes", () => {
  process.env.META_APP_ID = "1234567890";
  process.env.META_APP_SECRET = "secret-xyz";
  const raw = buildInstagramOAuthUrl({
    state: "state-abc",
    redirectUri: "https://app.autoventas.test/api/integrations/instagram/callback",
  });
  const url = new URL(raw);
  assert.equal(url.origin, "https://www.facebook.com");
  assert.equal(url.pathname, "/v21.0/dialog/oauth");
  assert.equal(url.searchParams.get("client_id"), "1234567890");
  assert.equal(url.searchParams.get("state"), "state-abc");
  assert.equal(
    url.searchParams.get("scope"),
    "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement",
  );
});

test("buildSignedInstagramJpegUrl ends in .jpg and includes exp + sig", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const raw = buildSignedInstagramJpegUrl({
    origin: "https://app.autoventas.test",
    tenantId: "t_123",
    imageId: "img_456",
  });
  const url = new URL(raw);
  assert.equal(url.pathname, "/api/integrations/instagram/image/img_456.jpg");
  assert.ok(Number(url.searchParams.get("exp")) > Math.floor(Date.now() / 1000));
  assert.ok(url.searchParams.get("sig"));
});

test("exchangeCodeForLongLivedToken and fetchConnectedInstagramAccount work with Meta Graph responses", async () => {
  process.env.META_APP_ID = "1234567890";
  process.env.META_APP_SECRET = "secret-xyz";

  const originalFetch = globalThis.fetch;
  const calls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.includes("fb_exchange_token")) {
      return new Response(JSON.stringify({ access_token: "long-token-60d", expires_in: 5184000 }), { status: 200 });
    }
    if (url.includes("/oauth/access_token")) {
      return new Response(JSON.stringify({ access_token: "short-token" }), { status: 200 });
    }
    if (url.includes("/me/accounts")) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "page_1",
              name: "Palermo Autos",
              instagram_business_account: { id: "17841400000000001", username: "palermoautos" },
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  try {
    const { accessToken, expiresAt } = await exchangeCodeForLongLivedToken({
      code: "code-123",
      redirectUri: "https://app.autoventas.test/api/integrations/instagram/callback",
    });
    assert.equal(accessToken, "long-token-60d");
    assert.ok(expiresAt.getTime() > Date.now() + 50 * 24 * 60 * 60 * 1000);

    const account = await fetchConnectedInstagramAccount(accessToken);
    assert.deepEqual(account, {
      instagramAccountId: "17841400000000001",
      instagramUsername: "palermoautos",
    });
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authConfig session callback assigns user role properly", () => {
  const result = authConfig.callbacks.session({
    session: {
      user: { id: "", tenantId: "", role: "SELLER", sessionVersion: 0, email: "a@b.com", name: "A" },
      expires: "2099-01-01",
    },
    token: {
      uid: "u_1",
      tenantId: "t_1",
      role: "OWNER",
      sv: 3,
    },
    trigger: "update",
    newSession: undefined,
  } as unknown as Parameters<typeof authConfig.callbacks.session>[0]);

  assert.equal(result.user.id, "u_1");
  assert.equal(result.user.tenantId, "t_1");
  assert.equal(result.user.role, "OWNER");
  assert.equal(result.user.sessionVersion, 3);
});
