import { notFound } from "next/navigation";
import { VehicleForm, type VehicleFormInitial } from "@/components/dashboard/VehicleForm";
import { VehicleInstagramAction } from "@/components/dashboard/VehicleInstagramAction";
import { requireTenant } from "@/lib/session";
import { getTenantOrigin } from "@/lib/site-url";

export default async function EditVehiclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, tenant } = await requireTenant();

  // tenantDb filtra por tenantId: un id de otra agencia devuelve null -> 404.
  const [vehicle, integration] = await Promise.all([
    db.vehicle.findUnique({
      where: { id },
      include: { images: { orderBy: { order: "asc" } } },
    }),
    db.socialIntegration.findFirst({
      select: {
        instagramAccountId: true,
        instagramUsername: true,
        tokenExpiresAt: true,
      },
    }),
  ]);
  if (!vehicle) notFound();

  const initial: VehicleFormInitial = {
    brand: vehicle.brand,
    model: vehicle.model,
    version: vehicle.version ?? "",
    year: vehicle.year,
    mileage: vehicle.mileage,
    price: Number(vehicle.price),
    currency: vehicle.currency,
    transmission: vehicle.transmission,
    fuelType: vehicle.fuelType,
    color: vehicle.color ?? "",
    description: vehicle.description ?? "",
    features: vehicle.features,
    status: vehicle.status,
    isFeatured: vehicle.isFeatured,
    images: vehicle.images.map((image) => ({
      localId: image.id,
      key: image.key,
      url: image.url,
      isCover: image.isCover,
      status: "done" as const,
      progress: 100,
      saved: true,
    })),
  };

  const orderedImages = [...vehicle.images].sort(
    (a, b) => Number(b.isCover) - Number(a.isCover) || a.order - b.order,
  );

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-6">
      <h1 className="text-3xl font-semibold tracking-tight font-display">
        Editar {vehicle.brand} {vehicle.model}
      </h1>
      <VehicleInstagramAction
        vehicle={{
          id: vehicle.id,
          brand: vehicle.brand,
          model: vehicle.model,
          version: vehicle.version,
          year: vehicle.year,
          mileage: vehicle.mileage,
          price: Number(vehicle.price),
          currency: vehicle.currency,
          transmission: vehicle.transmission,
          fuelType: vehicle.fuelType,
          color: vehicle.color,
          features: vehicle.features,
          coverUrl: orderedImages[0]?.url ?? null,
          imageCount: vehicle.images.length,
          instagramPostId: vehicle.instagramPostId,
          instagramPublishedAt: vehicle.instagramPublishedAt?.toISOString() ?? null,
        }}
        tenantName={tenant.name}
        tenantCity={tenant.city}
        catalogOrigin={getTenantOrigin(tenant)}
        integration={{
          connected: Boolean(integration?.instagramAccountId),
          username: integration?.instagramUsername ?? null,
          expired: Boolean(
            integration?.tokenExpiresAt && integration.tokenExpiresAt.getTime() <= Date.now(),
          ),
        }}
      />
      <VehicleForm mode="edit" vehicleId={vehicle.id} initial={initial} />
    </main>
  );
}
