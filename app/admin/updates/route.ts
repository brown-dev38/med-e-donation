import { getCurrentStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * Cheap change check polled by open admin pages. When `version` changes (a new donation, a status
 * change by another staff member, an email sent), the page refreshes its server data.
 */
export async function GET() {
  if (!(await getCurrentStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  const [donations, certificates, pending] = await Promise.all([
    prisma.donation.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
    prisma.acknowledgementCertificate.aggregate({ _max: { emailSentAt: true } }),
    prisma.donation.count({ where: { verificationStatus: "PENDING_SLIP_CHECK" } }),
  ]);
  const version = [donations._count._all, donations._max.updatedAt?.getTime() ?? 0, certificates._max.emailSentAt?.getTime() ?? 0, pending].join("-");
  return Response.json({ version, pending }, { headers: noStore });
}
