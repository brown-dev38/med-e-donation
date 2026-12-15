import "server-only";
import ExcelJS from "exceljs";

// Reads a list of scholarship students from an Excel (.xlsx) or CSV file.
// Columns are found by their header (Thai or English); without a header row, A/B/C/D are
// taken as student code / name / year / program (or name / code / year / program when column A
// holds names, the older layout). Separate prefix, first name and last name columns (common in
// registrar exports) are joined into one full name.

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export type StudentInput = { studentCode: string | null; fullName: string; yearLevel: number | null; program: string | null };
export type ParsedStudentRow = StudentInput & { line: number; error?: string };

/** The rules shared by the text box and the file import. Returns an error message, or the cleaned row. */
export function validateStudent(raw: { studentCode: string; fullName: string; year: string; program?: string }): { error: string } | StudentInput {
  const fullName = raw.fullName.replace(/\s+/g, " ").trim();
  const program = (raw.program ?? "").replace(/\s+/g, " ").trim();
  const studentCode = raw.studentCode.trim();
  const year = raw.year.trim();
  const yearLevel = year ? Number(year) : null;
  if (fullName.length < 2 || fullName.length > 255) return { error: "ชื่อไม่ถูกต้อง" };
  if (studentCode && !/^[A-Za-z0-9-]{1,20}$/.test(studentCode)) return { error: "รหัสนิสิตต้องเป็นตัวอักษรหรือตัวเลข ไม่เกิน 20 ตัว" };
  if (yearLevel !== null && !(Number.isInteger(yearLevel) && yearLevel >= 1 && yearLevel <= 6)) return { error: "ชั้นปีต้องเป็น 1–6" };
  if (program.length > 255) return { error: "ชื่อหลักสูตรยาวเกิน 255 ตัวอักษร" };
  return { studentCode: studentCode || null, fullName, yearLevel, program: program || null };
}

type Column = "fullName" | "prefix" | "firstName" | "lastName" | "studentCode" | "year" | "program";

const CODE = /^[A-Za-z0-9-]{1,20}$/;

/**
 * Splits one pasted line or header-less row into fields. The order is
 * รหัสนิสิต, ชื่อ–นามสกุล, ชั้นปี, หลักสูตร; a line that starts with a name (not a code) is read
 * in the older order ชื่อ, รหัส, ชั้นปี, หลักสูตร.
 */
export function splitStudentFields(cells: string[]) {
  const [a = "", b = "", year = "", ...rest] = cells.map((cell) => cell.trim());
  const program = rest.join(" ").trim();
  const nameFirst = a !== "" && !CODE.test(a);
  return nameFirst ? { fullName: a, studentCode: b, year, program } : { studentCode: a, fullName: b, year, program };
}

/** Header text → column. Checked in order, so "ชื่อ–นามสกุล" wins over plain "ชื่อ". */
const HEADER_RULES: [Column, RegExp][] = [
  ["fullName", /^(ชื่อ\s*[-–—]?\s*(สกุล|นามสกุล)|ชื่อเต็ม|full\s*name|name)$/i],
  ["prefix", /^(คำนำหน้า(ชื่อ)?|prefix|title)$/i],
  ["lastName", /^(นามสกุล|สกุล|last\s*name|surname)$/i],
  ["firstName", /^(ชื่อ|first\s*name)$/i],
  ["studentCode", /^(รหัส(นิสิต|นักศึกษา)?|student\s*(id|code)|code|id)$/i],
  ["year", /^(ชั้นปี(ที่)?|ปี|year(\s*level)?)$/i],
  ["program", /^(หลักสูตร|สาขา(วิชา)?|program(me)?|curriculum|major)$/i],
];

function columnFor(header: string): Column | null {
  const text = header.replace(/\s+/g, " ").trim();
  return HEADER_RULES.find(([, rule]) => rule.test(text))?.[0] ?? null;
}

/** Minimal CSV reader: commas or tabs, quoted fields with "" escapes, optional UTF-8 BOM. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const delimiter = text.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  const sheet = workbook.worksheets.find((candidate) => candidate.actualRowCount > 0);
  if (!sheet) return [];
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: string[] = [];
    for (let column = 1; column <= Math.max(row.cellCount, 1); column++) cells.push(row.getCell(column).text ?? "");
    rows[rowNumber - 1] = cells;
  });
  return Array.from(rows, (row) => row ?? []);
}

/** Detects the file type from its bytes (not its name): .xlsx is a ZIP, CSV is text. */
function isXlsx(bytes: Uint8Array) {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
function isOldXls(bytes: Uint8Array) {
  return bytes.length > 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

/**
 * Parses the file into rows with their spreadsheet line numbers. Returns an error message for
 * an unreadable file; individual bad rows carry their own error instead.
 */
export async function parseStudentFile(bytes: Uint8Array): Promise<{ error: string } | { rows: ParsedStudentRow[] }> {
  if (bytes.length === 0) return { error: "ไฟล์ว่างเปล่า" };
  if (bytes.length > MAX_IMPORT_BYTES) return { error: "ไฟล์ใหญ่เกิน 2 MB" };
  if (isOldXls(bytes)) return { error: "ไฟล์ .xls (Excel รุ่นเก่า) ยังไม่รองรับ กรุณาบันทึกเป็น .xlsx หรือ .csv แล้วลองใหม่" };

  let table: string[][];
  try {
    table = isXlsx(bytes) ? await readXlsx(bytes) : parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { error: "อ่านไฟล์ไม่ได้ กรุณาใช้ไฟล์ Excel (.xlsx) หรือ CSV แบบ UTF-8" };
  }

  // The header is the first row with any text; without recognised headers, use columns A/B/C.
  const headerIndex = table.findIndex((row) => row.some((cell) => cell.trim()));
  if (headerIndex < 0) return { error: "ไม่พบข้อมูลในไฟล์" };
  const headerColumns = table[headerIndex].map(columnFor);
  const hasHeader = headerColumns.some((column) => column !== null);
  // No header: positions as in the pasted-text format (code first, or name first in the older layout).
  const firstCell = (table[headerIndex][0] ?? "").trim();
  const nameFirst = !hasHeader && firstCell !== "" && !CODE.test(firstCell);
  const positions: Partial<Record<Column, number>> = nameFirst ? { fullName: 0, studentCode: 1, year: 2, program: 3 } : { studentCode: 0, fullName: 1, year: 2, program: 3 };
  const indexOf = (column: Column) => (hasHeader ? headerColumns.indexOf(column) : positions[column] ?? -1);
  const nameColumns = { fullName: indexOf("fullName"), prefix: indexOf("prefix"), firstName: indexOf("firstName"), lastName: indexOf("lastName") };
  if (nameColumns.fullName < 0 && nameColumns.firstName < 0) return { error: "ไม่พบคอลัมน์ชื่อ กรุณาใส่หัวคอลัมน์ “ชื่อ–นามสกุล” หรือ “ชื่อ” และ “นามสกุล”" };
  const codeColumn = indexOf("studentCode");
  const yearColumn = indexOf("year");
  const programColumn = indexOf("program");

  const rows: ParsedStudentRow[] = [];
  for (let index = hasHeader ? headerIndex + 1 : headerIndex; index < table.length; index++) {
    const cells = table[index];
    const cell = (column: number) => (column >= 0 ? (cells[column] ?? "").trim() : "");
    const fullName = nameColumns.fullName >= 0
      ? cell(nameColumns.fullName)
      : [cell(nameColumns.prefix), cell(nameColumns.firstName), cell(nameColumns.lastName)].filter(Boolean).join(" ").replace(/^(นาย|นาง|นางสาว)\s+/, "$1");
    const studentCode = cell(codeColumn);
    const year = cell(yearColumn).replace(/^ปี(ที่)?\s*/, "");
    const program = cell(programColumn);
    if (!fullName && !studentCode && !year && !program) continue; // blank line
    const result = validateStudent({ studentCode, fullName, year, program });
    // Invalid rows keep what was typed (when it is a number) so the preview shows the value to fix.
    rows.push("error" in result ? { line: index + 1, studentCode: studentCode || null, fullName, yearLevel: year && Number.isFinite(Number(year)) ? Number(year) : null, program: program || null, error: result.error } : { line: index + 1, ...result });
    if (rows.length > MAX_IMPORT_ROWS) return { error: `ไฟล์มีมากกว่า ${MAX_IMPORT_ROWS.toLocaleString("th-TH")} รายชื่อ กรุณาแบ่งเป็นหลายไฟล์` };
  }
  if (rows.length === 0) return { error: "ไม่พบรายชื่อในไฟล์" };
  return { rows };
}

/** A small sample file staff can fill in. */
export async function studentTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("รายชื่อนิสิต");
  sheet.columns = [
    { header: "รหัสนิสิต", key: "studentCode", width: 16 },
    { header: "ชื่อ–นามสกุล", key: "fullName", width: 34 },
    { header: "ชั้นปี", key: "year", width: 10 },
    { header: "หลักสูตร", key: "program", width: 30 },
  ];
  sheet.addRow({ studentCode: "65000001", fullName: "นายสมชาย ใจดี", year: 3, program: "แพทยศาสตรบัณฑิต" });
  sheet.addRow({ studentCode: "66000002", fullName: "นางสาวสมหญิง รักเรียน", year: 2, program: "แพทยศาสตรบัณฑิต" });
  sheet.getRow(1).font = { bold: true };
  sheet.getColumn("studentCode").numFmt = "@"; // keep leading zeros in student codes
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
