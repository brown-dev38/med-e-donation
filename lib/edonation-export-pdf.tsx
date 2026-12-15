import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { pdfThai } from "./certificate-pdf"; // also registers the Thai font
import { unreadableNote, type ExportBatch } from "./edonation-export";
import { formatAmount, thaiLongDate } from "./thai-text";

const GREEN = "#204d3c";
const MUTED = "#6e7d73";
const LINE = "#c9d3cc";
const styles = StyleSheet.create({
  page: { fontFamily: "NotoSansThai", paddingTop: 28, paddingBottom: 40, paddingHorizontal: 30, fontSize: 9, color: "#243e34" },
  header: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  logo: { width: 30, height: 33, objectFit: "contain" },
  title: { fontSize: 14, color: GREEN },
  warning: { marginBottom: 8, fontSize: 9, color: "#b8432a" },
  unreadable: { color: "#b8432a", backgroundColor: "#fbe6e1" },
  sub: { fontSize: 8.5, color: MUTED },
  table: { borderWidth: 0.7, borderColor: LINE },
  row: { flexDirection: "row", borderBottomWidth: 0.7, borderColor: LINE },
  head: { backgroundColor: "#32745b", color: "#fff" },
  total: { backgroundColor: "#f2f6f3" },
  cell: { paddingVertical: 4, paddingHorizontal: 4 },
  num: { textAlign: "right" },
  small: { fontSize: 7.5, color: MUTED },
  signs: { marginTop: 26, flexDirection: "row", justifyContent: "space-around" },
  sign: { width: 220, alignItems: "center" },
  signLine: { width: 180, borderTopWidth: 0.7, borderColor: "#9aa79e", marginTop: 30, marginBottom: 4 },
  footer: { position: "absolute", bottom: 18, left: 30, right: 30, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: MUTED },
});

const COLUMNS = [
  { title: "ที่", width: 24, num: true },
  { title: "เลขประจำตัวผู้เสียภาษี", width: 82 },
  { title: "ผู้บริจาค", flex: 1 },
  { title: "จำนวนเงิน (บาท)", width: 70, num: true },
  { title: "วัน–เวลาที่โอน", width: 78 },
  { title: "ใบอนุโมทนาบัตร", width: 70 },
  { title: "ลดหย่อนภาษี", width: 52 },
  { title: "เลขอ้างอิง", width: 104 },
] as const;

const cellStyle = (index: number) => {
  const column = COLUMNS[index];
  return [styles.cell, "flex" in column ? { flex: column.flex } : { width: column.width }, ...("num" in column && column.num ? [styles.num] : [])];
};

const shortDate = (date: Date) => date.toLocaleDateString("th-TH", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** A4 landscape list of one export batch, with signature lines for handing it to the finance office. */
export async function buildExportPdf({ batch, rows, unreadable }: ExportBatch) {
  const logo = await readFile(path.join(process.cwd(), "public/images/LogoMed2.png"));
  const exportedAt = `${thaiLongDate(batch.exportedAt)} เวลา ${batch.exportedAt.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })} น.`;

  const doc = (
    <Document title={`รายการผู้บริจาคส่งกองคลัง ${batch.batchNo}`} author="คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา" subject={batch.batchNo}>
      <Page size="A4" orientation="landscape" style={styles.page}>
        <View style={styles.header}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
          <Image style={styles.logo} src={{ data: logo, format: "png" }} />
          <View>
            <Text style={styles.title}>{pdfThai(`รายการผู้บริจาคส่งกองคลัง (e-Donation) — ชุด ${batch.batchNo}`)}</Text>
            <Text style={styles.sub}>{pdfThai(`คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา · ส่งออกโดย ${batch.exporter.fullName} · ${exportedAt} · ${batch.totalRecords} รายการ`)}</Text>
          </View>
        </View>

        {unreadable > 0 && <Text style={styles.warning}>{pdfThai(unreadableNote(unreadable))}</Text>}
        <View style={styles.table}>
          <View style={[styles.row, styles.head]} fixed>
            {COLUMNS.map((column, index) => <Text key={column.title} style={cellStyle(index)}>{pdfThai(column.title)}</Text>)}
          </View>
          {rows.map((row) => (
            <View key={row.referenceNo} style={styles.row} wrap={false}>
              <Text style={cellStyle(0)}>{row.no}</Text>
              <Text style={row.taxIdUnreadable ? [...cellStyle(1), styles.unreadable] : cellStyle(1)}>{row.taxId}</Text>
              <View style={cellStyle(2)}>
                <Text>{pdfThai(`${row.prefix} ${row.name}`.trim())}</Text>
                <Text style={styles.small}>{pdfThai(`${row.donorType} · ${row.fund}${row.student ? ` · นิสิต ${row.student}` : ""}`)}</Text>
              </View>
              <Text style={cellStyle(3)}>{formatAmount(row.amount)}</Text>
              <Text style={cellStyle(4)}>{pdfThai(`${shortDate(row.transferDate)} ${row.transferTime}`)}</Text>
              <Text style={cellStyle(5)}>{row.documentNo || "-"}</Text>
              <Text style={cellStyle(6)}>{pdfThai(row.taxDeduction)}</Text>
              <Text style={cellStyle(7)}>{row.referenceNo}</Text>
            </View>
          ))}
          <View style={[styles.row, styles.total]} wrap={false}>
            <Text style={[styles.cell, { flex: 1 }, styles.num]}>{pdfThai(`รวม ${batch.totalRecords} รายการ`)}</Text>
            <Text style={cellStyle(3)}>{formatAmount(batch.totalAmount)}</Text>
            <Text style={[styles.cell, { width: COLUMNS[4].width + COLUMNS[5].width + COLUMNS[6].width + COLUMNS[7].width }]}>{""}</Text>
          </View>
        </View>

        <View style={styles.signs} wrap={false}>
          <View style={styles.sign}>
            <View style={styles.signLine} />
            <Text>{pdfThai(`(${batch.exporter.fullName})`)}</Text>
            <Text style={styles.small}>{pdfThai("ผู้ส่ง · วันที่ ......../......../........")}</Text>
          </View>
          <View style={styles.sign}>
            <View style={styles.signLine} />
            <Text>{pdfThai("(.................................................)")}</Text>
            <Text style={styles.small}>{pdfThai("ผู้รับ กองคลัง · วันที่ ......../......../........")}</Text>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>{pdfThai(`ชุด ${batch.batchNo} · เอกสารมีเลขผู้เสียภาษีเต็ม โปรดเก็บรักษาเป็นความลับ (PDPA)`)}</Text>
          <Text render={({ pageNumber, totalPages }) => pdfThai(`หน้า ${pageNumber} / ${totalPages}`)} />
        </View>
      </Page>
    </Document>
  );
  return { buffer: await renderToBuffer(doc), fileName: `e-donation-${batch.batchNo}.pdf` };
}
