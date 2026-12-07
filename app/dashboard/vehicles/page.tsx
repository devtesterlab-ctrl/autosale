import { PlanBanner } from "@/components/dashboard/PlanBanner";
import { VehicleInventory, type InventoryVehicle } from "@/components/dashboard/VehicleInventory";
import { getPlanUsage } from "@/lib/plan-limits";
import { requireTenant } from "@/lib/session";
import { getTenantOrigin } from "@/lib/site-url";

export default async function VehiclesPage() {
  const { db, tenant } = await requireTenant();

  const [rows, usage, integration] = await Promise.all([
    db.vehicle.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      take: 300,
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
        status: true,
        isFeatured: true,
        instagramPostId: true,
        instagramPublishedAt: true,
        _count: { select: { images: true } },
        images: { orderBy: [{ isCover: "desc" }, { order: "asc" }], take: 1, select: { url: true } },
      },
    }),
    getPlanUsage(db, tenant.id, tenant.plan),
    db.socialIntegration.findFirst({
      select: {
        instagramAccountId: true,
        instagramUsername: true,
        tokenExpiresAt: true,
      },
    }),
  ]);

  const vehicles: InventoryVehicle[] = rows.map((row) => ({
    id: row.id,
    brand: row.brand,
    model: row.model,
    version: row.version,
    year: row.year,
    mileage: row.mileage,
    price: Number(row.price),
    currency: row.currency,
    transmission: row.transmission,
    fuelType: row.fuelType,
    color: row.color,
    features: row.features,
    status: row.status,
    isFeatured: row.isFeatured,
    coverUrl: row.images[0]?.url ?? null,
    imageCount: row._count.images,
    instagramPostId: row.instagramPostId,
    instagramPublishedAt: row.instagramPublishedAt?.toISOString() ?? null,
  }));

  const instagramIntegration = {
    connected: Boolean(integration?.instagramAccountId),
    username: integration?.instagramUsername ?? null,
    expired: Boolean(integration?.tokenExpiresAt && integration.tokenExpiresAt.getTime() <= Date.now()),
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <h1 className="text-3xl font-semibold tracking-tight font-display">Inventario</h1>
      <PlanBanner usage={usage} agencyName={tenant.name} />
      <VehicleInventory
        vehicles={vehicles}
        catalogOrigin={getTenantOrigin(tenant)}
        instagramIntegration={instagramIntegration}
        branding={{
          name: tenant.name,
          primaryColor: tenant.primaryColor,
          hasLogo: Boolean(tenant.logoUrl),
          whatsappNumber: tenant.whatsappNumber,
          instagramHandle: tenant.instagramHandle,
          city: tenant.city,
        }}
      />
    </main>
  );
}
