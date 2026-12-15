import "server-only";
import sharp from "sharp";
import type { CertificateImage } from "./certificate-pdf";
import { MAX_BACKGROUND_BYTES } from "./certificate-design";
import { detectSlipType } from "./slip-storage";

/**
 * The background image chosen in the design form. Null when no file was chosen.
 *
 * The image is decoded and re-encoded: react-pdf silently leaves out an image it cannot read, so a damaged
 * file has to be refused here. It also fixes phone rotation and keeps every certificate small enough to email.
 */
export async function readBackgroundUpload(formData: FormData): Promise<CertificateImage | { error: string } | null> {
  const file = formData.get("background");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_BACKGROUND_BYTES) return { error: "ภาพพื้นหลังต้องไม่เกิน 3 MB" };
  const source = Buffer.from(await file.arrayBuffer());
  if (!detectSlipType(source)) return { error: "ภาพพื้นหลังต้องเป็น PNG หรือ JPG" };
  try {
    const image = sharp(source, { failOn: "error", limitInputPixels: 60_000_000 });
    const { hasAlpha } = await image.metadata();
    const sized = image.rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).toColourspace("srgb");
    return hasAlpha ? { data: await sized.png().toBuffer(), format: "png" } : { data: await sized.jpeg({ quality: 88 }).toBuffer(), format: "jpg" };
  } catch {
    return { error: "เปิดภาพนี้ไม่ได้ ไฟล์อาจเสียหายหรือภาพใหญ่เกินไป กรุณาใช้ภาพอื่น" };
  }
}
