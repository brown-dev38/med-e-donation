"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { otherSessionsWhere, requireStaff } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { duplicateError, passwordError, readProfileFields } from "@/lib/staff-profile";

// "My account": every signed-in staff member (admin or employee) manages their own name, login and password.
// The role is never read from the form; only an admin can change roles, from user management.

export type AccountState = null | { status: "error" | "success"; message: string };

const error = (message: string) => ({ status: "error", message }) as const;
const clientIp = async () => ((await headers()).get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null;
const field = (formData: FormData, name: string) => (typeof formData.get(name) === "string" ? String(formData.get(name)) : "");

/** Checks the current password; a wrong one is logged so repeated guesses show up in the audit log. */
async function checkCurrentPassword(userId: number, password: string) {
  const user = await prisma.adminUser.findUnique({ where: { userId }, select: { passwordHash: true } });
  if (user && password && (await verifyPassword(password, user.passwordHash))) return true;
  await prisma.auditLog.create({ data: { userId, action: "ACCOUNT_PASSWORD_FAILED", targetTable: "admin_users", targetId: String(userId), ipAddress: await clientIp() } });
  return false;
}

export async function updateOwnProfile(_previous: AccountState, formData: FormData): Promise<AccountState> {
  const me = await requireStaff();
  const profile = readProfileFields(formData);
  if ("error" in profile) return error(profile.error);
  const changed = (Object.keys(profile) as (keyof typeof profile)[]).filter((key) => me[key] !== profile[key]);
  if (changed.length === 0) return { status: "success", message: "ไม่มีข้อมูลที่เปลี่ยนแปลง" };
  // The email is the sign-in name: changing it needs the current password.
  if (changed.includes("email") && !(await checkCurrentPassword(me.userId, field(formData, "currentPassword")))) {
    return error("รหัสผ่านปัจจุบันไม่ถูกต้อง (ต้องกรอกเมื่อเปลี่ยนอีเมล)");
  }
  const duplicate = await duplicateError(profile.username, profile.email, me.userId);
  if (duplicate) return error(duplicate);
  await prisma.$transaction([
    prisma.adminUser.update({ where: { userId: me.userId }, data: profile }),
    prisma.auditLog.create({ data: { userId: me.userId, action: "ACCOUNT_UPDATE_PROFILE", targetTable: "admin_users", targetId: String(me.userId), details: { changed }, ipAddress: await clientIp() } }),
  ]);
  refresh();
  return { status: "success", message: changed.includes("email") ? `บันทึกแล้ว ครั้งต่อไปให้เข้าสู่ระบบด้วย ${profile.email}` : "บันทึกข้อมูลบัญชีแล้ว" };
}

export async function changeOwnPassword(_previous: AccountState, formData: FormData): Promise<AccountState> {
  const me = await requireStaff();
  const current = field(formData, "currentPassword");
  const next = field(formData, "newPassword");
  const invalid = passwordError(next);
  if (invalid) return error(invalid);
  if (next !== field(formData, "confirmPassword")) return error("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
  if (next === current) return error("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม");
  if (!(await checkCurrentPassword(me.userId, current))) return error("รหัสผ่านปัจจุบันไม่ถูกต้อง");
  const passwordHash = await hashPassword(next);
  const others = await otherSessionsWhere(me.userId);
  const ipAddress = await clientIp();
  const signedOut = await prisma.$transaction(async (tx) => {
    await tx.adminUser.update({ where: { userId: me.userId }, data: { passwordHash } });
    // Anyone who knew the old password is signed out; this browser stays signed in.
    const { count } = await tx.adminSession.deleteMany({ where: others });
    await tx.auditLog.create({ data: { userId: me.userId, action: "ACCOUNT_CHANGE_PASSWORD", targetTable: "admin_users", targetId: String(me.userId), details: { sessions: count }, ipAddress } });
    return count;
  });
  refresh();
  return { status: "success", message: signedOut > 0 ? `เปลี่ยนรหัสผ่านแล้ว และออกจากระบบอุปกรณ์อื่น ${signedOut} เครื่อง` : "เปลี่ยนรหัสผ่านแล้ว" };
}

/** Takes no input; the form only confirms. */
export async function signOutOtherSessions(): Promise<AccountState> {
  const me = await requireStaff();
  const others = await otherSessionsWhere(me.userId);
  const ipAddress = await clientIp();
  const count = await prisma.$transaction(async (tx) => {
    const result = await tx.adminSession.deleteMany({ where: others });
    await tx.auditLog.create({ data: { userId: me.userId, action: "ACCOUNT_SIGN_OUT_OTHERS", targetTable: "admin_users", targetId: String(me.userId), details: { sessions: result.count }, ipAddress } });
    return result.count;
  });
  refresh();
  return { status: "success", message: count > 0 ? `ออกจากระบบอุปกรณ์อื่น ${count} เครื่องแล้ว` : "ไม่มีอุปกรณ์อื่นที่เข้าสู่ระบบอยู่" };
}
