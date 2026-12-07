import sharp from "sharp";
import { verifyHmac } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { isAllowedImageUrl } from "@/lib/image-proxy";
import { idSchema } from "@/lib/validators/vehicle";

export const runtime = "nodejs";

const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const MIN_IG_ASPECT = 0.8; // 4:5
const MAX_IG_ASPECT = 1.91; // 1.91:1

/**
 * Sirve una imagen de vehículo en formato JPEG compatible con Instagram Graph API
 * (que no acepta WebP). Protegido por firma HMAC temporal generada al publicar.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ imageId: string }> },
) {
  const { imageId: rawId } = await params;
  const cleanId = rawId.replace(/\.jpe?g$/i, "");
  const parsedId = idSchema.safeParse(cleanId);
  if (!parsedId.success) return new Response("Not found", { status: 404 });

  const search = new URL(request.url).searchParams;
  const expRaw = search.get("exp");
  const sig = search.get("sig");
  const exp = Number(expRaw);
  if (!expRaw || !sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return new Response("Forbidden", { status: 403 });
  }

  const record = await prisma.vehicleImage.findUnique({
    where: { id: parsedId.data },
    select: { id: true, tenantId: true, url: true },
  });
  if (!record || !verifyHmac(`${record.tenantId}:${record.id}:${expRaw}`, sig)) {
    return new Response("Forbidden", { status: 403 });
  }

  if (!isAllowedImageUrl(record.url)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const upstream = await fetch(record.url, { signal: AbortSignal.timeout(10_000) });
    if (!upstream.ok) return new Response("Not found", { status: 404 });

    const declaredLength = Number(upstream.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_SOURCE_BYTES) return new Response("Payload too large", { status: 413 });

    const source = Buffer.from(await upstream.arrayBuffer());
    if (source.byteLength > MAX_SOURCE_BYTES) return new Response("Payload too large", { status: 413 });

    let pipeline = sharp(source).rotate().flatten({ background: "#ffffff" });
    const meta = await pipeline.metadata();

    if (meta.width && meta.height) {
      const ratio = meta.width / meta.height;
      if (ratio < MIN_IG_ASPECT) {
        pipeline = pipeline.resize(1080, 1350, { fit: "cover", position: "attention" });
      } else if (ratio > MAX_IG_ASPECT) {
        pipeline = pipeline.resize(1200, 630, { fit: "cover", position: "attention" });
      } else if (meta.width > 1440) {
        pipeline = pipeline.resize({ width: 1440, withoutEnlargement: true });
      }
    }

    const jpeg = await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer();

    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=1800",
      },
    });
  } catch (error) {
    console.error("[instagram/image]", error);
    return new Response("Not found", { status: 404 });
  }
}
