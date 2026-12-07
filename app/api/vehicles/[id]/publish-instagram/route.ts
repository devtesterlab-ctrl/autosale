import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { InstagramIntegrationError, publishVehicleToInstagram } from "@/lib/instagram";
import { INSTAGRAM_CAPTION_MAX_LENGTH } from "@/lib/instagram-caption";
import { getAuthenticatedTenant, UnauthorizedError } from "@/lib/session";
import { idSchema } from "@/lib/validators/vehicle";

const bodySchema = z.object({
  caption: z.string().trim().max(INSTAGRAM_CAPTION_MAX_LENGTH, "El copy supera los 2200 caracteres.").optional(),
});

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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let ctx: Awaited<ReturnType<typeof getAuthenticatedTenant>>;
  try {
    ctx = await getAuthenticatedTenant();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    throw error;
  }

  const { id } = await params;
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Vehículo inválido" }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsedBody = bodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: parsedBody.error.issues[0]?.message ?? "Datos inválidos" },
      { status: 400 },
    );
  }

  try {
    const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || getRequestOrigin(request);
    const result = await publishVehicleToInstagram(ctx.tenantId, parsedId.data, {
      caption: parsedBody.data.caption,
      appOrigin,
    });

    revalidatePath("/dashboard/vehicles");
    revalidatePath(`/dashboard/vehicles/${parsedId.data}/edit`);

    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof InstagramIntegrationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[publish-instagram]", error);
    return NextResponse.json(
      { error: "No pudimos publicar en Instagram. Probá de nuevo." },
      { status: 500 },
    );
  }
}
