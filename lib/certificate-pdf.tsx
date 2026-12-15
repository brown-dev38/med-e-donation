import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { CertificateDesign } from "./certificate-design";
import { fiscalYearBe, formatDocumentNo } from "./certificate-number";
import type { CertificateSettings } from "./certificate-settings";
import { readPrivateFile, type ImageType } from "./slip-storage";
import { bahtText, formatAmount, thaiLongDate } from "./thai-text";

Font.register({ family: "NotoSansThai", src: path.join(process.cwd(), "app/fonts/NotoSansThai.ttf") });
// Line breaks come from the word segmentation below, so never hyphenate inside a word.
Font.registerHyphenationCallback((word) => [word]);

const segmenter = new Intl.Segmenter("th", { granularity: "word" });

/**
 * Prepares Thai text for react-pdf:
 * - zero-width spaces between words, because Thai has no spaces and the line breaker needs break points;
 * - SARA AM is split into NIKHAHIT + SARA AA, because the PDF text layout loses one character per SARA AM otherwise.
 */
export function pdfThai(text: string) {
  const decomposed = text.replace(/([่-๋]?)ำ/g, "ํ$1า");
  return Array.from(segmenter.segment(decomposed), (part) => part.segment).join("​");
}

export type CertificateData = {
  documentNo: string;
  referenceNo: string;
  donorName: string;
  amount: string;
  fundName: string;
  studentName: string | null;
  issuedAt: Date;
  transferDate: Date;
};

// Sizes are points on A4 landscape (842 x 595). The design page draws the same layout in HTML
// (app/admin/settings/certificate/design/certificate-preview.tsx): change both together.
const createStyles = (design: CertificateDesign) => {
  const soft = { color: design.textColor, opacity: 0.7 };
  return StyleSheet.create({
    page: { fontFamily: "NotoSansThai", padding: 22, backgroundColor: design.paperColor, color: design.textColor },
    background: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    backgroundImage: { width: "100%", height: "100%", objectFit: "cover", opacity: design.backgroundOpacity / 100 },
    frame: { flex: 1, borderWidth: design.frameStyle === "none" ? 0 : 2, borderColor: design.accentColor, padding: 6 },
    inner: { flex: 1, borderWidth: design.frameStyle === "double" ? 0.7 : 0, borderColor: design.accentColor, paddingVertical: 22, paddingHorizontal: 48, alignItems: "center" },
    docNo: { position: "absolute", top: 14, right: 18, fontSize: 9, ...soft },
    logo: { width: 54, height: 60, objectFit: "contain" },
    org: { marginTop: 6, fontSize: 13, color: design.primaryColor },
    title: { marginTop: 2, fontSize: 30, color: design.primaryColor },
    subtitle: { fontSize: 9, letterSpacing: 2.5, color: design.accentColor },
    body: { marginTop: 14, fontSize: 13, textAlign: "center" },
    donor: { marginTop: 4, fontSize: 24, color: design.primaryColor, textAlign: "center" },
    line: { marginTop: 8, fontSize: 13, textAlign: "center", lineHeight: 1.6 },
    amount: { color: design.primaryColor },
    blessing: { marginTop: 10, fontSize: 12, textAlign: "center", opacity: 0.85 },
    bottom: { marginTop: "auto", width: "100%", flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
    meta: { fontSize: 9, lineHeight: 1.6, maxWidth: 300, ...soft },
    signer: { alignItems: "center", width: 250 },
    signature: { height: 42, width: 160, objectFit: "contain" },
    signatureSpace: { height: 42 },
    signLine: { width: 200, borderTopWidth: 0.7, borderColor: design.textColor, opacity: 0.5, marginBottom: 4 },
    signerName: { fontSize: 11 },
    signerPosition: { fontSize: 9, textAlign: "center", ...soft },
  });
};

export type CertificateImage = { data: Buffer; format: ImageType };

const loadImage = async (relative: string | null): Promise<CertificateImage | null> => {
  const data = relative ? await readPrivateFile(relative).catch(() => null) : null;
  return data && { data, format: relative!.endsWith(".png") ? "png" : "jpg" };
};

/** Fictional donor for previews. */
export function sampleCertificate(now = new Date()): CertificateData {
  return {
    documentNo: formatDocumentNo(fiscalYearBe(now), 1),
    referenceNo: "MEDUP-YYYYMMDD-001",
    donorName: "นายตัวอย่าง ใจบุญ",
    amount: "1000.00",
    fundName: "ทุนการศึกษาสำหรับนิสิตแพทย์ที่ขาดแคลนทุนทรัพย์ (คณะจัดสรรให้กับนิสิต)",
    studentName: null,
    issuedAt: now,
    transferDate: new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`),
  };
}

/** `unsavedBackground`: an uploaded image to preview instead of the saved one (null = none). */
export async function renderCertificatePdf(data: CertificateData, settings: CertificateSettings, unsavedBackground?: CertificateImage | null) {
  const styles = createStyles(settings);
  const [logo, signature, background] = await Promise.all([
    readFile(path.join(process.cwd(), "public/images/LogoMed2.png")),
    loadImage(settings.signatureImagePath),
    unsavedBackground === undefined ? loadImage(settings.backgroundImagePath) : unsavedBackground,
  ]);

  const doc = (
    <Document title={`${settings.title} ${data.documentNo}`} author={settings.orgName} subject={data.referenceNo}>
      <Page size="A4" orientation="landscape" style={styles.page}>
        {/* Without "fixed" the full-height image fills the page and pushes the text to a second one. */}
        {background && (
          <View style={styles.background} fixed>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
            <Image style={styles.backgroundImage} src={background} />
          </View>
        )}
        <View style={styles.frame}>
          <View style={styles.inner}>
            <Text style={styles.docNo}>{pdfThai(`เลขที่ ${data.documentNo}`)}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
            {settings.showLogo && <Image style={styles.logo} src={{ data: logo, format: "png" }} />}
            <Text style={styles.org}>{pdfThai(settings.orgName)}</Text>
            <Text style={styles.title}>{pdfThai(settings.title)}</Text>
            <Text style={styles.subtitle}>{settings.subtitle}</Text>
            <Text style={styles.body}>{pdfThai(settings.bodyText)}</Text>
            <Text style={styles.donor}>{pdfThai(data.donorName)}</Text>
            <Text style={styles.line}>
              {pdfThai("ที่ได้บริจาคเงินจำนวน ")}
              <Text style={styles.amount}>{pdfThai(`${formatAmount(data.amount)} บาท (${bahtText(data.amount)})`)}</Text>
              {"\n"}
              {pdfThai(`เพื่อ${data.fundName}`)}
              {data.studentName ? `\n${pdfThai(`นิสิตผู้รับทุน ${data.studentName}`)}` : ""}
            </Text>
            <Text style={styles.blessing}>{pdfThai(settings.blessingText)}</Text>
            <View style={styles.bottom}>
              <Text style={styles.meta}>
                {pdfThai(`ออกให้ ณ วันที่ ${thaiLongDate(data.issuedAt)}`)}
                {"\n"}
                {pdfThai(`วันที่บริจาค ${thaiLongDate(data.transferDate, "utcDate")} · เลขอ้างอิง ${data.referenceNo}`)}
                {"\n"}
                {pdfThai(settings.footerNote)}
              </Text>
              <View style={styles.signer}>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
                {signature ? <Image style={styles.signature} src={signature} /> : <View style={styles.signatureSpace} />}
                <View style={styles.signLine} />
                <Text style={styles.signerName}>{pdfThai(`(${settings.signerName})`)}</Text>
                <Text style={styles.signerPosition}>{pdfThai(settings.signerPosition)}</Text>
              </View>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
