import "server-only";
import { prisma } from "./prisma";

// Validation shared by user management (admins editing anyone) and "my account" (anyone editing themselves).

export type StaffProfile = { username: string; fullName: string; email: string };

const str = (formData: FormData, name: string, max: number) => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
};

export const passwordError = (password: string) => (password.length < 8 || password.length > 256 ? "รหัสผ่านต้องมี 8–256 ตัวอักษร" : null);

/** Name, email and username from a form, or the first problem found. */
export function readProfileFields(formData: FormData): { error: string } | StaffProfile {
  const username = str(formData, "username", 100);
  const fullName = str(formData, "fullName", 255).replace(/\s+/g, " ");
  const email = str(formData, "email", 255).toLowerCase();
  if (fullName.length < 2) return { error: "กรุณากรอกชื่อ–นามสกุล" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "กรุณากรอกอีเมลให้ถูกต้อง" };
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(username)) return { error: "ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข . _ - อย่างน้อย 3 ตัว" };
  return { username, fullName, email };
}

/** An error message when the username or email already belongs to another account. */
export async function duplicateError(username: string, email: string, exceptUserId?: number) {
  const taken = await prisma.adminUser.findFirst({
    where: { OR: [{ username }, { email }], ...(exceptUserId ? { userId: { not: exceptUserId } } : {}) },
    select: { username: true },
  });
  if (!taken) return null;
  return taken.username === username ? "ชื่อผู้ใช้นี้มีอยู่แล้ว" : "อีเมลนี้มีผู้ใช้งานแล้ว";
}
