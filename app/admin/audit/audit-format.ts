import type { Prisma } from "@/generated/prisma/client";
import { ROLE_LABELS } from "@/lib/roles";
import { STATUS_LABELS, type DonationStatus } from "../admin-shell";
import { STEP_PAYMENT, STEP_RD } from "../donations/steps";

// Thai names for audit_logs.action, shared by the audit log page, "my account" and the donation detail.

export const AUDIT_LABELS: Record<string, string> = {
  ADMIN_LOGIN: "เข้าสู่ระบบ",
  ADMIN_LOGIN_FAILED: "เข้าสู่ระบบไม่สำเร็จ",
  ADMIN_LOGOUT: "ออกจากระบบ",
  ADMIN_USER_CREATE: "เพิ่มผู้ใช้งาน",
  ADMIN_USER_UPDATE: "แก้ไขข้อมูลผู้ใช้งาน",
  ADMIN_USER_SET_ROLE: "เปลี่ยนสิทธิ์ผู้ใช้งาน",
  ADMIN_USER_ACTIVATE: "เปิดใช้งานบัญชี",
  ADMIN_USER_DEACTIVATE: "ปิดใช้งานบัญชี",
  ADMIN_USER_UNLOCK: "ปลดล็อกบัญชี",
  ADMIN_USER_RESET_PASSWORD: "ตั้งรหัสผ่านใหม่ให้ผู้ใช้งาน",
  ADMIN_PASSWORD_RESET: "ตั้งรหัสผ่านใหม่ให้ผู้ใช้งาน",
  ACCOUNT_UPDATE_PROFILE: "แก้ไขข้อมูลบัญชีของตัวเอง",
  ACCOUNT_CHANGE_PASSWORD: "เปลี่ยนรหัสผ่านของตัวเอง",
  ACCOUNT_PASSWORD_FAILED: "ยืนยันรหัสผ่านปัจจุบันไม่ผ่าน",
  ACCOUNT_SIGN_OUT_OTHERS: "ออกจากระบบอุปกรณ์อื่น",
  APPROVE_SLIP: STEP_PAYMENT,
  REJECT_SLIP: "ไม่อนุมัติสลิป",
  VIEW_TAX_ID: "ดูเลขผู้เสียภาษีเต็ม",
  APPROVE_RD_SUBMISSION: STEP_RD,
  CHANGE_STATUS: "ผู้ดูแลเปลี่ยนสถานะ",
  DELETE_DONATION: "ลบรายการบริจาค",
  SEND_CERTIFICATE_EMAIL: "ส่งอีเมลใบอนุโมทนาบัตร",
  SEND_RD_EMAIL: "ส่งข้อความยืนยันสรรพากร",
  RESEND_CERTIFICATE_EMAIL: "ส่งอีเมลใบอนุโมทนาบัตรอีกครั้ง",
  RESEND_RD_EMAIL: "ส่งอีเมลยืนยันสรรพากรอีกครั้ง",
  SEND_CERTIFICATE_EMAIL_MANUAL: "บันทึกว่าส่งอีเมลใบอนุโมทนาบัตรเอง",
  SEND_RD_EMAIL_MANUAL: "บันทึกว่าส่งข้อความยืนยันสรรพากรเอง",
  REGENERATE_CERTIFICATE: "สร้าง PDF ใบอนุโมทนาบัตรใหม่",
  DOWNLOAD_CERTIFICATE: "ดาวน์โหลดใบอนุโมทนาบัตร",
  EXPORT_EXCEL_EDONATION: "ส่งออกข้อมูลให้กองคลัง",
  DOWNLOAD_EXCEL_EDONATION: "ดาวน์โหลดไฟล์ส่งออก (Excel)",
  DOWNLOAD_PDF_EDONATION: "ดาวน์โหลดไฟล์ส่งออก (PDF)",
  CREATE_FUND: "เพิ่มวัตถุประสงค์ทุน",
  UPDATE_FUND_SETTINGS: "แก้ไขวัตถุประสงค์ทุน",
  DELETE_FUND: "ลบวัตถุประสงค์ทุน",
  UPDATE_SHARED_PAYMENT: "แก้ไขบัญชีรับเงินรวม",
  UPDATE_CERTIFICATE_SETTINGS: "แก้ไขการตั้งค่าใบอนุโมทนาบัตร",
  UPDATE_CERTIFICATE_DESIGN: "แก้ไขแบบใบอนุโมทนาบัตร",
  ADD_STUDENTS: "เพิ่มรายชื่อนิสิต",
  EXPORT_STUDENTS: "ส่งออกรายชื่อนิสิต (Excel)",
  IMPORT_STUDENTS: "นำเข้ารายชื่อนิสิตจากไฟล์",
  STUDENT_UPDATE: "แก้ไขข้อมูลนิสิต",
  STUDENT_ACTIVATE: "แสดงรายชื่อนิสิตบนฟอร์ม",
  STUDENT_DEACTIVATE: "ซ่อนรายชื่อนิสิตจากฟอร์ม",
  STUDENT_DELETE: "ลบรายชื่อนิสิต",
};

export const auditLabel = (action: string) => AUDIT_LABELS[action] ?? action;

/** Failed sign-ins and wrong current passwords are highlighted. */
export const isWarning = (action: string) => action === "ADMIN_LOGIN_FAILED" || action === "ACCOUNT_PASSWORD_FAILED" || action.startsWith("DELETE_");

const LOGIN_ACTIONS = ["ADMIN_LOGIN", "ADMIN_LOGIN_FAILED", "ADMIN_LOGOUT"];
const SETTINGS_TABLES = ["scholarship_funds", "payment_settings", "certificate_settings", "scholarship_students"];

export const AUDIT_CATEGORIES = {
  donations: { label: "รายการบริจาค", where: { targetTable: "donations" } },
  exports: { label: "ส่งออกกองคลัง", where: { targetTable: "edonation_export_batches" } },
  settings: { label: "ตั้งค่า", where: { targetTable: { in: SETTINGS_TABLES } } },
  users: { label: "ผู้ใช้งานและบัญชี", where: { targetTable: "admin_users", action: { notIn: LOGIN_ACTIONS } } },
  login: { label: "เข้า–ออกระบบ", where: { action: { in: LOGIN_ACTIONS } } },
} satisfies Record<string, { label: string; where: Prisma.AuditLogWhereInput }>;

export type AuditCategory = keyof typeof AUDIT_CATEGORIES;
export const isAuditCategory = (value: unknown): value is AuditCategory => typeof value === "string" && value in AUDIT_CATEGORIES;

const PROFILE_FIELDS: Record<string, string> = { fullName: "ชื่อ–นามสกุล", email: "อีเมล", username: "ชื่อผู้ใช้", role: "สิทธิ์" };
const FUND_FIELDS: Record<string, string> = {
  fundNameTh: "ชื่อทุน", fundDescription: "คำอธิบาย", isActive: "เปิด/ปิดรับบริจาค", requiresStudentName: "ระบุนิสิต", paymentMode: "บัญชีรับเงิน",
  bankName: "ธนาคาร", bankCode: "รหัสธนาคาร", bankAccountNo: "เลขที่บัญชี", bankAccountName: "ชื่อบัญชี", promptpayId: "พร้อมเพย์", qrType: "ชนิด QR",
};

const STUDENT_FIELDS: Record<string, string> = { studentCode: "รหัสนิสิต", fullName: "ชื่อ–นามสกุล", yearLevel: "ชั้นปี", program: "หลักสูตร" };

const asRecord = (details: Prisma.JsonValue | null): Record<string, unknown> =>
  details && typeof details === "object" && !Array.isArray(details) ? (details as Record<string, unknown>) : {};
const fieldList = (value: unknown, names: Record<string, string>) =>
  Array.isArray(value) && value.length > 0 ? value.map((key) => names[String(key)] ?? String(key)).join(", ") : null;
const baht = (value: unknown) => `${Number(value).toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท`;

/** A one-line, human-readable summary of audit_logs.details. Never includes secrets (none are logged). */
export function describeDetails(action: string, raw: Prisma.JsonValue | null): string {
  const d = asRecord(raw);
  const parts: unknown[] = (() => {
    switch (action) {
      case "APPROVE_SLIP": return [d.documentNo ? `ออกใบอนุโมทนาบัตร ${d.documentNo}` : null];
      case "REJECT_SLIP": return [d.reason ? `เหตุผล: ${d.reason}` : null];
      case "CHANGE_STATUS": return [
        `${STATUS_LABELS[d.from as DonationStatus] ?? d.from} → ${STATUS_LABELS[d.to as DonationStatus] ?? d.to}`,
        d.reason ? `เหตุผล: ${d.reason}` : null,
      ];
      case "DELETE_DONATION": return [d.donor && `${d.donor}`, d.amount && baht(d.amount), d.documentNo && `ใบอนุโมทนาบัตร ${d.documentNo}`, d.reason && `เหตุผล: ${d.reason}`];
      case "SEND_CERTIFICATE_EMAIL": case "SEND_RD_EMAIL": return ["ok" in d ? (d.ok ? "ส่งสำเร็จ" : "ส่งไม่สำเร็จ") : null];
      case "EXPORT_EXCEL_EDONATION": return [d.records != null && `${d.records} รายการ`, d.totalAmount && baht(d.totalAmount), Number(d.reexported) > 0 && `ส่งออกซ้ำ ${d.reexported}`];
      case "ADMIN_USER_CREATE": return [d.username && `ชื่อผู้ใช้ ${d.username}`, d.role && `สิทธิ์ ${ROLE_LABELS[d.role as keyof typeof ROLE_LABELS] ?? d.role}`];
      case "ADMIN_USER_UPDATE": case "ACCOUNT_UPDATE_PROFILE": { const list = fieldList(d.changed, PROFILE_FIELDS); return [list && `แก้ไข: ${list}`]; }
      case "ACCOUNT_SIGN_OUT_OTHERS": case "ACCOUNT_CHANGE_PASSWORD": return [Number(d.sessions) > 0 && `ออกจากระบบอุปกรณ์อื่น ${d.sessions} เครื่อง`];
      case "UPDATE_FUND_SETTINGS": { const list = fieldList(d.changed, FUND_FIELDS); return [list ? `แก้ไข: ${list}` : "ไม่มีข้อมูลเปลี่ยนแปลง"]; }
      case "STUDENT_UPDATE": { const list = fieldList(d.changed, STUDENT_FIELDS); return [list && `แก้ไข: ${list}`]; }
      case "EXPORT_STUDENTS": return [d.program && `${d.program}`, d.records != null && `${d.records} รายชื่อ`];
      case "UPDATE_CERTIFICATE_SETTINGS": return ["emailAutoSend" in d && `วิธีส่งอีเมล: ${d.emailAutoSend ? "ส่งอัตโนมัติ" : "ส่งเอง"}`];
      case "CREATE_FUND": return [d.fundCode && `รหัส ${d.fundCode}`];
      case "ADD_STUDENTS": case "IMPORT_STUDENTS": return [d.fileName && `ไฟล์ ${d.fileName}`, d.added != null && `เพิ่ม ${d.added} รายชื่อ`, Array.isArray(d.errors) && d.errors.length > 0 && `แถวผิดพลาด ${d.errors.length}`];
      default: return Object.entries(d).filter(([, value]) => value !== null && typeof value !== "object").map(([key, value]) => `${key}: ${value}`);
    }
  })();
  return parts.filter((part): part is string => typeof part === "string" && part !== "").join(" · ");
}
