import type { NextRequest } from "next/server";
import { getCurrentStaff } from "@/lib/auth";
import { getCertificatePdf } from "@/lib/donor-notifications";
import { prisma } from "@/lib/prisma";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Certificates name the donor, so they need a staff session and are never cached by shared caches.
// `?download=1` saves the file (e.g. to hand it to a donor without email) and is recorded in the audit log.
export async function GET(request: NextRequest, ctx: RouteContext<"/admin/certificates/[id]">) {
  const staff = await getCurrentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const file = await getCertificatePdf(id).catch(() => null);
  if (!file) return new Response("Not found", { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  if (download) {
    const ipAddress = (request.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null;
    await prisma.auditLog.create({ data: { userId: staff.userId, action: "DOWNLOAD_CERTIFICATE", targetTable: "donations", targetId: id, ipAddress } });
  }
  return new Response(new Uint8Array(file.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
