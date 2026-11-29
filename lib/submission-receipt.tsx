import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { pdfThai } from "./certificate-pdf"; // also registers the Thai font
import { prisma } from "./prisma";
import { readPrivateFile } from "./slip-storage";
import { bahtText, formatAmount, thaiLongDate } from "./thai-text";

const GREEN = "#204d3c";
const MUTED = "#6e7d73";
const styles = StyleSheet.create({
  page: { fontFamily: "NotoSansThai", paddingVertical: 36, paddingHorizontal: 44, fontSize: 11, color: "#243e34" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1.2, borderColor: GREEN, paddingBottom: 10 },
  logo: { width: 38, height: 42, objectFit: "contain" },
  org: { fontSize: 13, color: GREEN },
  orgSub: { fontSize: 9, color: MUTED },
  title: { marginTop: 18, fontSize: 18, color: GREEN },
  lead: { marginTop: 4, fontSize: 10, color: MUTED },
  content: { marginTop: 14, flexDirection: "row", gap: 14, alignItems: "flex-start" },
  table: { flex: 1, borderWidth: 0.7, borderColor: "#c9d3cc" },
  row: { flexDirection: "row", borderBottomWidth: 0.7, borderColor: "#c9d3cc" },
  rowLast: { flexDirection: "row" },
  label: { width: 120, padding: 6, backgroundColor: "#f2f6f3", color: MUTED },
  value: { flex: 1, padding: 6 },
  strong: { color: GREEN },
  slipBox: { width: 150, alignItems: "center", padding: 6, borderWidth: 0.7, borderColor: "#c9d3cc" },
  slipTitle: { fontSize: 9, color: MUTED, marginBottom: 6 },
  slip: { width: 138, height: 300, objectFit: "contain" },
  note: { marginTop: 16, padding: 8, backgroundColor: "#fff7e6", fontSize: 9.5, lineHeight: 1.6, color: "#6b4f1d" },
  footer: { position: "absolute", bottom: 22, left: 44, right: 44, fontSize: 8.5, color: MUTED, textAlign: "center" },
});

const STATUS_TEXT: Record<string, string> = {
  PENDING_SLIP_CHECK: "รอเจ้าหน้าที่ตรวจสอบสลิป",
  WAITING_TREASURY_RD: "ตรวจสอบยอดเงินแล้ว รอนำส่งข้อมูลกรมสรรพากร",
  COMPLETED_RD: "นำส่งข้อมูลกรมสรรพากรแล้ว",
  REJECTED: "ไม่ผ่านการตรวจสอบ กรุณาติดต่อเจ้าหน้าที่",
};

/**
 * The donor's own record of what they submitted (not the acknowledgement certificate and not a tax receipt).
 * Shows only the masked tax ID, because the file may be shared or stored on a phone.
 */
export async function renderSubmissionReceipt(donationId: string, now = new Date()) {
  const donation = await prisma.donation.findUnique({ where: { donationId }, include: { fund: { select: { fundNameTh: true } } } });
  if (!donation) return null;
  const [logo, slip] = await Promise.all([
    readFile(path.join(process.cwd(), "public/images/LogoMed2.png")),
    readPrivateFile(donation.slipFilePath).catch(() => null),
  ]);
  const transfer = `${thaiLongDate(donation.transferDate, "utcDate")} เวลา ${donation.transferTime.toISOString().slice(11, 16)} น.`;
  const rows: [string, string, boolean?][] = [
    ["เลขอ้างอิงรายการ", donation.referenceNo, true],
    ["วันที่ส่งข้อมูล", `${thaiLongDate(donation.createdAt)} เวลา ${donation.createdAt.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })} น.`],
    ["วัตถุประสงค์", donation.fund.fundNameTh],
    ...(donation.studentRecipientName ? [["นิสิตผู้รับทุน", donation.studentRecipientName] as [string, string]] : []),
    ["จำนวนเงิน", `${formatAmount(donation.amount)} บาท (${bahtText(donation.amount.toString())})`, true],
    ["วัน–เวลาที่โอน", transfer],
    ["ผู้บริจาค", `${donation.donorPrefix} ${donation.donorName}`.trim()],
    ["ประเภทผู้บริจาค", donation.donorType === "CORPORATE" ? "นิติบุคคล" : "บุคคลธรรมดา"],
    ["เลขประจำตัวผู้เสียภาษี", donation.taxIdMasked],
    ["อีเมลรับใบอนุโมทนาบัตร", donation.email ?? "ไม่ได้ระบุ (ติดต่อรับจากเจ้าหน้าที่)"],
    ["ลดหย่อนภาษี", donation.needTaxDeduction ? "ต้องการ (e-Donation)" : "ไม่ต้องการ"],
    ["สถานะ ณ วันที่พิมพ์", STATUS_TEXT[donation.verificationStatus] ?? donation.verificationStatus],
  ];

  const doc = (
    <Document title={`หลักฐานการส่งข้อมูลการบริจาค ${donation.referenceNo}`} author="คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา" subject={donation.referenceNo}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
          <Image style={styles.logo} src={{ data: logo, format: "png" }} />
          <View>
            <Text style={styles.org}>{pdfThai("คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา")}</Text>
            <Text style={styles.orgSub}>{pdfThai("MED UP e-Donation · กองทุนทุนการศึกษานิสิตแพทย์")}</Text>
          </View>
        </View>
        <Text style={styles.title}>{pdfThai("หลักฐานการส่งข้อมูลการบริจาค")}</Text>
        <Text style={styles.lead}>{pdfThai("ระบบได้รับข้อมูลและสลิปโอนเงินของท่านแล้ว โปรดเก็บเอกสารนี้ไว้เป็นหลักฐาน")}</Text>
        <View style={styles.content}>
        <View style={styles.table}>
          {rows.map(([label, value, strong], index) => (
            <View key={label} style={index === rows.length - 1 ? styles.rowLast : styles.row} wrap={false}>
              <Text style={styles.label}>{pdfThai(label)}</Text>
              <Text style={strong ? [styles.value, styles.strong] : styles.value}>{pdfThai(value)}</Text>
            </View>
          ))}
        </View>
        {slip && (
          <View style={styles.slipBox}>
            <Text style={styles.slipTitle}>{pdfThai("สลิปโอนเงินที่แนบ")}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
            <Image style={styles.slip} src={{ data: slip, format: donation.slipFilePath.endsWith(".png") ? "png" : "jpg" }} />
          </View>
        )}
        </View>
        <Text style={styles.note}>
          {pdfThai("เอกสารนี้เป็นหลักฐานการส่งข้อมูลเท่านั้น ไม่ใช่ใบอนุโมทนาบัตรหรือใบเสร็จรับเงิน เจ้าหน้าที่จะตรวจสอบยอดโอนกับบัญชีธนาคารแล้วออกใบอนุโมทนาบัตรให้ท่าน และนำส่งข้อมูลลดหย่อนภาษีเข้าระบบ e-Donation ของกรมสรรพากรภายใน 2 สัปดาห์หลังตรวจสอบ")}
        </Text>
        <Text style={styles.footer} fixed>{pdfThai(`พิมพ์เมื่อ ${thaiLongDate(now)} · สอบถาม medicine@up.ac.th · 054-466-666 ต่อ 7019`)}</Text>
      </Page>
    </Document>
  );
  return { pdf: await renderToBuffer(doc), fileName: `${donation.referenceNo}-receipt.pdf` };
}
