import type { CSSProperties } from "react";
import type { CertificateDesign } from "@/lib/certificate-design";

export type PreviewContent = Record<"orgName" | "title" | "subtitle" | "bodyText" | "blessingText" | "footerNote" | "signerName" | "signerPosition" | "documentNo" | "amount" | "date", string> & { signature: string | null };

/** PDF points as a share of the A4 landscape width, so the sheet scales with its container. */
const pt = (value: number) => `${(value / 841.89) * 100}cqw`;

/**
 * The certificate drawn in HTML so that changes show at once. Same layout as createStyles() in
 * lib/certificate-pdf.tsx (change both together); "เปิดเป็น PDF" shows the real file.
 */
export default function CertificatePreview({ design, background, content }: { design: CertificateDesign; background: string | null; content: PreviewContent }) {
  const primary: CSSProperties = { color: design.primaryColor };
  const text = (size: number, style: CSSProperties = {}): CSSProperties => ({ fontSize: pt(size), ...style });
  return (
    <div className="cd-sheet-box">
      <div className="cd-sheet" role="img" aria-label="ตัวอย่างใบอนุโมทนาบัตร" style={{ backgroundColor: design.paperColor, color: design.textColor, padding: pt(22) }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private or not-yet-uploaded image */}
        {background && <img className="cd-sheet-bg" src={background} alt="" style={{ opacity: design.backgroundOpacity / 100 }} />}
        <div className="cd-sheet-frame" style={{ border: design.frameStyle === "none" ? 0 : `${pt(2)} solid ${design.accentColor}`, padding: pt(6) }}>
          <div className="cd-sheet-inner" style={{ border: design.frameStyle === "double" ? `max(1px, ${pt(0.7)}) solid ${design.accentColor}` : 0, padding: `${pt(22)} ${pt(48)}` }}>
            <span className="cd-soft" style={text(9, { position: "absolute", top: pt(14), right: pt(18) })}>เลขที่ {content.documentNo}</span>
            {/* eslint-disable-next-line @next/next/no-img-element -- sized in container units */}
            {design.showLogo && <img src="/images/LogoMed2.png" alt="" style={{ width: pt(54), height: pt(60), objectFit: "contain" }} />}
            <span style={text(13, { ...primary, marginTop: pt(6) })}>{content.orgName}</span>
            <span style={text(30, { ...primary, marginTop: pt(2) })}>{content.title}</span>
            <span style={text(9, { color: design.accentColor, letterSpacing: pt(2.5) })}>{content.subtitle}</span>
            <span style={text(13, { marginTop: pt(14) })}>{content.bodyText}</span>
            <span style={text(24, { ...primary, marginTop: pt(4) })}>นายตัวอย่าง ใจบุญ</span>
            <span style={text(13, { marginTop: pt(8), lineHeight: 1.6 })}>ที่ได้บริจาคเงินจำนวน <span style={primary}>{content.amount}</span><br />เพื่อทุนการศึกษาสำหรับนิสิตแพทย์ที่ขาดแคลนทุนทรัพย์ (คณะจัดสรรให้กับนิสิต)</span>
            <span style={text(12, { marginTop: pt(10), opacity: 0.85 })}>{content.blessingText}</span>
            <div className="cd-sheet-bottom">
              <span className="cd-soft" style={text(9, { lineHeight: 1.6, maxWidth: pt(300), textAlign: "left" })}>ออกให้ ณ วันที่ {content.date}<br />วันที่บริจาค {content.date} · เลขอ้างอิง MEDUP-YYYYMMDD-001<br />{content.footerNote}</span>
              <div className="cd-sheet-signer" style={{ width: pt(250) }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private admin-only image */}
                {content.signature ? <img src={content.signature} alt="" style={{ height: pt(42), width: pt(160), objectFit: "contain" }} /> : <span style={{ height: pt(42) }} />}
                <span style={{ width: pt(200), borderTop: `1px solid ${design.textColor}`, opacity: 0.5, marginBottom: pt(4) }} />
                <span style={text(11)}>({content.signerName})</span>
                <span className="cd-soft" style={text(9)}>{content.signerPosition}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
