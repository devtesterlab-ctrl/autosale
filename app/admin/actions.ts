"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getPlatformAdmin } from "@/lib/admin";
import { invalidateTenantCatalog, SYSTEM_STATUS_TAG } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { passwordResetEmail } from "@/lib/email-templates";
import { generateToken, hashToken, RESET_TOKEN_TTL_MS } from "@/lib/password-reset";
import { canUseCustomDomain } from "@/lib/plan-config";
import { deleteObjects, getR2Bucket, getR2Client, keyFromPublicUrl } from "@/lib/r2";
import { getAppOrigin } from "@/lib/site-url";
import { getSystemStatus } from "@/lib/system-status";
import type { SystemStatus } from "@/lib/system-status-types";
import { ForbiddenError, UnauthorizedError } from "@/lib/session";
import { idSchema } from "@/lib/validators/vehicle";

// Este módulo usa `prisma` directo a propósito: el administrador de la plataforma opera sobre todas
// las agencias. Cada acción exige getPlatformAdmin() antes de tocar nada y deja registro de auditoría.

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

async function authenticateAdmin() {
  try {
    return await getPlatformAdmin();
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return null;
    throw error;
  }
}

async function audit(adminEmail: string, tenant: { id: string; name: string }, action: string, detail: string) {
  await prisma.adminAuditLog.create({
    data: { adminEmail, tenantId: tenant.id, tenantName: tenant.name, action, detail },
  });
}

function refreshAdminViews(tenantId: string) {
  revalidatePath("/admin");
  revalidatePath(`/admin/agencias/${tenantId}`);
}

const tenantSelect = { id: true, name: true, slug: true, customDomain: true, plan: true, isActive: true } as const;

const planSchema = z.object({ tenantId: idSchema, plan: z.enum(["FREE", "STARTER", "PRO"]) });
const activeSchema = z.object({ tenantId: idSchema, active: z.boolean() });

const DOMAIN_PATTERN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const domainSchema = z.object({
  tenantId: idSchema,
  domain: z.string().trim().toLowerCase().regex(DOMAIN_PATTERN, "Dominio inválido (ej: www.miagencia.com)").nullable(),
});

export async function setTenantPlan(input: unknown): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos.");
  const { tenantId, plan } = parsed.data;

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: tenantSelect });
  if (!tenant) return fail("No encontramos esa agencia.");
  if (tenant.plan === plan) return { ok: true, data: null };

  // Si el nuevo plan no incluye dominio propio, se quita para que no quede asignado sin funcionar.
  const clearDomain = !canUseCustomDomain(plan) && tenant.customDomain !== null;

  const updated = await prisma.tenant.update({
    where: { id: tenantId },
    data: { plan, ...(clearDomain ? { customDomain: null } : {}) },
    select: { id: true, slug: true, customDomain: true },
  });

  await audit(
    admin.user.email,
    tenant,
    "plan",
    `${tenant.plan} → ${plan}${clearDomain ? ` (se quitó el dominio ${tenant.customDomain})` : ""}`,
  );
  invalidateTenantCatalog(updated, { slug: tenant.slug, customDomain: tenant.customDomain });
  refreshAdminViews(tenantId);
  return { ok: true, data: null };
}

export async function setTenantActive(input: unknown): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = activeSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos.");
  const { tenantId, active } = parsed.data;

  if (!active && tenantId === admin.tenantId) return fail("No podés suspender tu propia agencia.");

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: tenantSelect });
  if (!tenant) return fail("No encontramos esa agencia.");
  if (tenant.isActive === active) return { ok: true, data: null };

  const updated = await prisma.tenant.update({
    where: { id: tenantId },
    data: { isActive: active },
    select: { id: true, slug: true, customDomain: true },
  });

  await audit(admin.user.email, tenant, active ? "reactivar" : "suspender", active ? "Agencia reactivada" : "Agencia suspendida");
  invalidateTenantCatalog(updated);
  refreshAdminViews(tenantId);
  return { ok: true, data: null };
}

export async function setTenantCustomDomain(input: unknown): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = domainSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos.");
  const { tenantId, domain } = parsed.data;

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: tenantSelect });
  if (!tenant) return fail("No encontramos esa agencia.");

  if (domain) {
    if (!canUseCustomDomain(tenant.plan)) return fail("El plan de esta agencia no incluye dominio propio.");
    const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000").split(":")[0].toLowerCase();
    if (domain === root || domain.endsWith(`.${root}`)) {
      return fail("Ese dominio pertenece a la plataforma: usá el subdominio (slug) de la agencia.");
    }
  }
  if (tenant.customDomain === domain) return { ok: true, data: null };

  try {
    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: { customDomain: domain },
      select: { id: true, slug: true, customDomain: true },
    });

    await audit(
      admin.user.email,
      tenant,
      "dominio",
      `${tenant.customDomain ?? "(ninguno)"} → ${domain ?? "(ninguno)"}`,
    );
    invalidateTenantCatalog(updated, { slug: tenant.slug, customDomain: tenant.customDomain });
    if (domain) invalidateTenantCatalog({ ...updated, customDomain: domain });
    refreshAdminViews(tenantId);
    return { ok: true, data: null };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("Ese dominio ya está asignado a otra agencia.");
    }
    console.error("[setTenantCustomDomain]", error);
    return fail("No pudimos guardar el dominio.");
  }
}

export async function refreshSystemStatusAction(): Promise<ActionResult<SystemStatus>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  revalidateTag(SYSTEM_STATUS_TAG);
  revalidatePath("/admin/estado");
  const status = await getSystemStatus();
  return { ok: true, data: status };
}

export async function sendTestEmailAction(): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const sent = await sendEmail({
    to: admin.user.email,
    subject: "Prueba de correo · Autoventas",
    html: "<p>El envío de emails desde <strong>Autoventas</strong> funciona correctamente.</p>",
    text: "El envío de emails desde Autoventas funciona correctamente.",
  });

  return sent ? { ok: true, data: null } : fail("No pudimos enviar el email de prueba.");
}

export async function testPhotoUploadAction(): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const key = `tenants/system-check/health-${Date.now()}.txt`;
  try {
    await getR2Client().send(
      new PutObjectCommand({
        Bucket: getR2Bucket(),
        Key: key,
        Body: "ok",
        ContentType: "text/plain",
      }),
    );
    await deleteObjects([key]);
    return { ok: true, data: null };
  } catch (error) {
    console.error("[testPhotoUploadAction]", error);
    return fail("No pudimos escribir en el bucket R2.");
  }
}

const notesSchema = z.object({
  tenantId: idSchema,
  adminNotes: z.string().trim().max(1000).nullable(),
  planExpiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
    .nullable(),
});

export async function updateTenantAdminNotes(input: unknown): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = notesSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos.");
  const { tenantId, adminNotes, planExpiresAt } = parsed.data;

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true } });
  if (!tenant) return fail("No encontramos esa agencia.");

  const expiresDate = planExpiresAt ? new Date(`${planExpiresAt}T12:00:00.000Z`) : null;
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { adminNotes: adminNotes || null, planExpiresAt: expiresDate },
  });

  await audit(
    admin.user.email,
    tenant,
    "notas",
    `Vencimiento: ${planExpiresAt ?? "sin fecha"}${adminNotes ? ` · ${adminNotes.slice(0, 80)}` : ""}`,
  );
  refreshAdminViews(tenantId);
  return { ok: true, data: null };
}

export async function sendOwnerPasswordReset(input: unknown): Promise<ActionResult<{ email: string }>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = z.object({ tenantId: idSchema }).safeParse(input);
  if (!parsed.success) return fail("Datos inválidos.");
  const { tenantId } = parsed.data;

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      users: { where: { role: "OWNER" }, take: 1, select: { id: true, email: true, name: true } },
    },
  });
  if (!tenant) return fail("No encontramos esa agencia.");
  const owner = tenant.users[0];
  if (!owner) return fail("Esta agencia no tiene un dueño asignado.");

  const token = generateToken();
  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId: owner.id } }),
    prisma.passwordResetToken.create({
      data: {
        userId: owner.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    }),
  ]);

  const link = `${getAppOrigin()}/reset-password?token=${token}`;
  const sent = await sendEmail({ to: owner.email, ...passwordResetEmail({ name: owner.name, link }) });
  if (!sent) return fail("No pudimos enviar el email de recuperación.");

  await audit(admin.user.email, tenant, "reset_clave", `Link enviado a ${owner.email}`);
  refreshAdminViews(tenantId);
  return { ok: true, data: { email: owner.email } };
}

const deleteTenantSchema = z.object({
  tenantId: idSchema,
  confirmSlug: z.string().trim().min(1),
});

export async function deleteTenantPermanently(input: unknown): Promise<ActionResult<null>> {
  const admin = await authenticateAdmin();
  if (!admin) return fail("No autorizado.");

  const parsed = deleteTenantSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos.");
  const { tenantId, confirmSlug } = parsed.data;

  if (tenantId === admin.tenantId) return fail("No podés eliminar tu propia agencia.");

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      slug: true,
      customDomain: true,
      logoUrl: true,
      isActive: true,
      vehicleImages: { select: { key: true } },
    },
  });
  if (!tenant) return fail("No encontramos esa agencia.");
  if (tenant.isActive) return fail("Primero suspendé la agencia antes de eliminarla definitivamente.");
  if (confirmSlug.toLowerCase() !== tenant.slug.toLowerCase()) {
    return fail(`Escribí "${tenant.slug}" para confirmar la eliminación.`);
  }

  const r2Keys = tenant.vehicleImages.map((image) => image.key);
  if (tenant.logoUrl) {
    const logoKey = keyFromPublicUrl(tenant.logoUrl);
    if (logoKey) r2Keys.push(logoKey);
  }
  await deleteObjects(r2Keys);

  await prisma.tenant.delete({ where: { id: tenantId } });
  await audit(
    admin.user.email,
    tenant,
    "eliminar",
    `Agencia eliminada definitivamente (${r2Keys.length} archivos limpiados en R2)`,
  );
  invalidateTenantCatalog(tenant);
  revalidatePath("/admin");
  return { ok: true, data: null };
}
