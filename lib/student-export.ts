import "server-only";
import ExcelJS from "exceljs";

export type ExportStudent = { studentCode: string | null; fullName: string; yearLevel: number | null; program: string | null; isActive: boolean; createdAt: Date };

/**
 * The student list as .xlsx. The first four headers match the import (รหัสนิสิต, ชื่อ–นามสกุล,
 * ชั้นปี, หลักสูตร), so the file can be imported again; the extra columns are ignored there.
 */
export async function studentWorkbook(students: ExportStudent[], title: string) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MED UP e-Donation";
  const sheet = workbook.addWorksheet("รายชื่อนิสิต", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "รหัสนิสิต", key: "studentCode", width: 16 },
    { header: "ชื่อ–นามสกุล", key: "fullName", width: 34 },
    { header: "ชั้นปี", key: "yearLevel", width: 9 },
    { header: "หลักสูตร", key: "program", width: 32 },
    { header: "สถานะบนฟอร์มบริจาค", key: "status", width: 20 },
    { header: "วันที่เพิ่ม", key: "createdAt", width: 14 },
  ];
  for (const student of students) {
    sheet.addRow({
      studentCode: student.studentCode ?? "",
      fullName: student.fullName,
      yearLevel: student.yearLevel ?? "",
      program: student.program ?? "",
      status: student.isActive ? "แสดง" : "ซ่อน",
      // Bangkok calendar day, stored as a date-only value.
      createdAt: new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(student.createdAt)}T00:00:00Z`),
    });
  }
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF32745B" } };
  header.height = 22;
  sheet.getColumn("studentCode").numFmt = "@"; // keep leading zeros
  sheet.getColumn("createdAt").numFmt = "dd/mm/yyyy";
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 6 } };
  workbook.title = title;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
