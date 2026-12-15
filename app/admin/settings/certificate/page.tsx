import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { getCertificateSettings } from "@/lib/certificate-settings";
import { mailDelivery } from "@/lib/mailer";
import { TEMPLATE_FIELDS } from "@/lib/thai-text";
import { CertificateSettingsEditor } from "../settings-forms";

export const metadata: Metadata = { title: "ตั้งค่าใบอนุโมทนาบัตร | MED e-Donation" };
export const instant = false;

async function CertificateSettingsPage() {
  await requireAdmin(); // each page checks the session itself; the layout does not re-render on navigation
  const { signatureImagePath, ...settings } = await getCertificateSettings();
  const form = { ...settings, backgroundImagePath: null, hasSignature: !!signatureImagePath, mailDelivery: mailDelivery() }; // server file paths stay on the server
  return (
    <main className="admin-main">
      <p className="admin-eyebrow">SETTINGS</p>
      <div className="admin-welcome"><div><h1>ใบอนุโมทนาบัตรและอีเมล</h1><p>ข้อความ ผู้ลงนาม ลายเซ็น และอีเมลที่ส่งถึงผู้บริจาค ใบที่ออกไปแล้วจะไม่เปลี่ยน เว้นแต่กด “สร้าง PDF ใหม่” ในหน้าต่างส่งอีเมลของรายการนั้น</p></div></div>
      <section className="admin-panel cd-promo"><div><h2>หน้าตาใบอนุโมทนาบัตร</h2><p className="admin-hint">เลือกชุดสี กรอบ และภาพพื้นหลัง พร้อมดูตัวอย่างทันที</p></div><Link href="/admin/settings/certificate/design" className="admin-button">ออกแบบใบอนุโมทนาบัตร →</Link></section>
      <CertificateSettingsEditor settings={form} fields={TEMPLATE_FIELDS} />
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลด…</main>}><CertificateSettingsPage /></Suspense>
  );
}
