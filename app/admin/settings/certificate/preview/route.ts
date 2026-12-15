import { getCurrentStaff } from "@/lib/auth";
import { readBackgroundUpload } from "@/lib/certificate-background";
import { parseDesign } from "@/lib/certificate-design";
import { renderCertificatePdf, sampleCertificate } from "@/lib/certificate-pdf";
import { getCertificateSettings } from "@/lib/certificate-settings";

const PRIVATE = { "Cache-Control": "private, no-store" };

async function deny() {
  const staff = await getCurrentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401, headers: PRIVATE });
  return staff.role === "ADMIN" ? null : new Response("Forbidden", { status: 403, headers: PRIVATE }); // settings are admin-only
}

const pdfResponse = (pdf: Buffer) =>
  new Response(new Uint8Array(pdf), { headers: { ...PRIVATE, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="certificate-preview.pdf"' } });
const textError = (message: string) => new Response(message, { status: 400, headers: { ...PRIVATE, "Content-Type": "text/plain; charset=utf-8" } });

/** Sample certificate with the saved settings and fictional donor data. */
export async function GET() {
  const denied = await deny();
  if (denied) return denied;
  return pdfResponse(await renderCertificatePdf(sampleCertificate(), await getCertificateSettings()));
}

/** The same sample with the design form's unsaved values. Nothing is stored. */
export async function POST(request: Request) {
  const denied = await deny();
  if (denied) return denied;
  const formData = await request.formData();
  const design = parseDesign(formData);
  if (!design) return textError("ค่าการออกแบบไม่ถูกต้อง");
  const upload = await readBackgroundUpload(formData);
  if (upload && "error" in upload) return textError(upload.error);
  const background = upload ?? (formData.get("removeBackground") === "on" ? null : undefined);
  try {
    return pdfResponse(await renderCertificatePdf(sampleCertificate(), { ...(await getCertificateSettings()), ...design }, background));
  } catch {
    return textError("สร้าง PDF ด้วยภาพนี้ไม่ได้ กรุณาใช้ภาพอื่น");
  }
}
