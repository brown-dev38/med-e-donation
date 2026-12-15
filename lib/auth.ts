import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "./prisma";
import { verifyPassword } from "./password";

const COOKIE_NAME = "medup_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;
const LOCK_MS = 15 * 60 * 1000;
const INVALID_CREDENTIALS = "อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับชั่วคราว กรุณาลองใหม่ภายหลัง";
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const dummyHash = `scrypt:32768:8:3:${"0".repeat(32)}:${"0".repeat(128)}`;

/** The client IP for the audit log (first X-Forwarded-For entry), if known. */
async function requestIp() {
  return ((await headers()).get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null;
}

export async function authenticateAdmin(email: string, password: string) {
  const user = await prisma.adminUser.findUnique({ where: { email } });
  const validPassword = await verifyPassword(password, user?.passwordHash ?? dummyHash);
  const now = new Date();
  const ipAddress = await requestIp();
  if (!user || !user.isActive || (user.lockedUntil && user.lockedUntil > now)) {
    return { error: INVALID_CREDENTIALS };
  }

  if (!validPassword) {
    await prisma.$transaction(async (tx) => {
      // Reset an old failure window, then increment atomically for concurrent requests.
      await tx.adminUser.updateMany({
        where: { userId: user.userId, OR: [{ lastFailedLoginAt: null }, { lastFailedLoginAt: { lt: new Date(now.getTime() - LOCK_MS) } }] },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      const failed = await tx.adminUser.update({
        where: { userId: user.userId },
        data: { failedLoginAttempts: { increment: 1 }, lastFailedLoginAt: now },
      });
      if (failed.failedLoginAttempts >= 5) {
        await tx.adminUser.update({ where: { userId: user.userId }, data: { lockedUntil: new Date(now.getTime() + LOCK_MS) } });
      }
      await tx.auditLog.create({ data: { userId: user.userId, action: "ADMIN_LOGIN_FAILED", targetTable: "admin_users", targetId: String(user.userId), ipAddress } });
    });
    return { error: INVALID_CREDENTIALS };
  }

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + SESSION_SECONDS * 1000);
  const cookieStore = await cookies();
  const oldToken = cookieStore.get(COOKIE_NAME)?.value;
  await prisma.$transaction(async (tx) => {
    if (oldToken && /^[a-f0-9]{64}$/.test(oldToken)) {
      await tx.adminSession.deleteMany({ where: { tokenHash: tokenHash(oldToken) } });
    }
    await tx.adminSession.deleteMany({ where: { expiresAt: { lte: now } } });
    await tx.adminSession.create({ data: { tokenHash: tokenHash(token), userId: user.userId, expiresAt } });
    await tx.adminUser.update({ where: { userId: user.userId }, data: { lastLoginAt: now, failedLoginAttempts: 0, lastFailedLoginAt: null, lockedUntil: null } });
    await tx.auditLog.create({ data: { userId: user.userId, action: "ADMIN_LOGIN", targetTable: "admin_users", targetId: String(user.userId), ipAddress } });
  });
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
    expires: expiresAt,
  });
  return { success: true };
}

/** The signed-in staff member (any role), or null. */
export const getCurrentStaff = cache(async () => {
  // Session expiry and database access must run at request time, including prefetches.
  await connection();
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: tokenHash(token) },
    select: {
      expiresAt: true,
      user: { select: { userId: true, username: true, fullName: true, email: true, role: true, isActive: true, lastLoginAt: true } },
    },
  });
  if (!session || session.expiresAt <= new Date() || !session.user.isActive) return null;
  return session.user;
});

/** Any signed-in staff member (ADMIN or EMPLOYEE): daily donation work. */
export async function requireStaff() {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/login");
  return staff;
}

/** ADMIN only: settings and user management. Employees are sent back to the dashboard. */
export async function requireAdmin() {
  const staff = await requireStaff();
  if (staff.role !== "ADMIN") redirect("/admin");
  return staff;
}

/** Matches the user's sessions on other browsers/devices (all but the one making this request). */
export async function otherSessionsWhere(userId: number) {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  const current = token && /^[a-f0-9]{64}$/.test(token) ? tokenHash(token) : "";
  return { userId, tokenHash: { not: current } };
}

export async function deleteAdminSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const ipAddress = await requestIp();
    await prisma.$transaction(async (tx) => {
      const session = await tx.adminSession.findUnique({ where: { tokenHash: tokenHash(token) } });
      await tx.adminSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
      if (session) await tx.auditLog.create({ data: { userId: session.userId, action: "ADMIN_LOGOUT", targetTable: "admin_users", targetId: String(session.userId), ipAddress } });
    });
  }
  cookieStore.delete(COOKIE_NAME);
}
