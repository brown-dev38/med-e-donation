import type { NextRequest } from "next/server";
import { verifyReceiptToken } from "@/lib/donor-crypto";
import { renderSubmissionReceipt } from "@/lib/submission-receipt";

const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };

// Public, but only with the signed, expiring token handed to the donor right after submitting.
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t") ?? "";
  const donationId = token.length <= 200 ? verifyReceiptToken(token) : null;
  if (!donationId) return new Response("ลิงก์หมดอายุหรือไม่ถูกต้อง กรุณาติดต่อเจ้าหน้าที่พร้อมเลขอ้างอิง", { status: 404, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  const file = await renderSubmissionReceipt(donationId).catch((error: unknown) => {
    console.error("Receipt PDF failed", error instanceof Error ? error.message : "unknown error");
    return null;
  });
  if (!file) return new Response("ไม่พบรายการ", { status: 404, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(new Uint8Array(file.pdf), {
    headers: { ...noStore, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file.fileName}"` },
  });
}
