import { NextResponse } from "next/server";
import { ForbiddenError, getOwnerTenant, UnauthorizedError } from "@/lib/session";

export async function POST() {
  try {
    const ctx = await getOwnerTenant();
    await ctx.db.socialIntegration.deleteMany({});
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    console.error("[instagram/disconnect]", error);
    return NextResponse.json({ error: "No pudimos desconectar Instagram." }, { status: 500 });
  }
}
