import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { getCertificateSettings } from "@/lib/certificate-settings";
import { fiscalYearBe, formatDocumentNo } from "@/lib/certificate-number";
import { prisma } from "@/lib/prisma";
import { bahtText, formatAmount, thaiLongDate } from "@/lib/thai-text";
import DesignEditor from "./design-editor";

export const metadata: Metadata = { title: "ออกแบบใบอนุโมทนาบัตร | MED e-Donation" };
export const instant = false;

async function CertificateDesignPage() {
  await requireAdmin();
  const [settings, saved] = await Promise.all([getCertificateSettings(), prisma.certificateSetting.findUnique({ where: { settingId: 1 }, select: { updatedAt: true } })]);
  const now = new Date();
  const { primaryColor, accentColor, textColor, paperColor, frameStyle, showLogo, backgroundOpacity } = settings;
  return (
    <main className="admin-main">
      <Link href="/admin/settings/certificate" className="admin-back">← กลับใบอนุโมทนาบัตรและอีเมล</Link>
      <div className="admin-welcome"><div><h1>ออกแบบใบอนุโมทนาบัตร</h1><p>แบบใหม่ใช้กับใบที่ออกหลังจากบันทึก ใบที่ออกไปแล้วไม่เปลี่ยน เว้นแต่กด “สร้าง PDF ใหม่” ในหน้าต่างส่งอีเมลของรายการนั้น</p></div></div>
      <DesignEditor
        saved={{ primaryColor, accentColor, textColor, paperColor, frameStyle, showLogo, backgroundOpacity }}
        savedBackground={settings.backgroundImagePath ? `/admin/settings/certificate/background?v=${saved?.updatedAt.getTime() ?? 0}` : null}
        content={{
          orgName: settings.orgName, title: settings.title, subtitle: settings.subtitle, bodyText: settings.bodyText, blessingText: settings.blessingText,
          footerNote: settings.footerNote, signerName: settings.signerName, signerPosition: settings.signerPosition,
          signature: settings.signatureImagePath ? "/admin/settings/signature" : null,
          documentNo: formatDocumentNo(fiscalYearBe(now), 1),
          amount: `${formatAmount(1000)} บาท (${bahtText(1000)})`,
          date: thaiLongDate(now),
        }}
      />
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลด…</main>}><CertificateDesignPage /></Suspense>
  );
}
