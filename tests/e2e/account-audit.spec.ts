import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { hashPassword, verifyPassword } from "../../lib/password";
import { confirmModal, expectToast } from "./ui";

const suffix = randomBytes(6).toString("hex");
const adminEmail = `audit-admin-${suffix}@example.test`;
const staffEmail = `audit-staff-${suffix}@example.test`;
const staffNewEmail = `audit-staff-new-${suffix}@example.test`;
const adminPassword = randomBytes(24).toString("hex");
const staffPassword = randomBytes(24).toString("hex");
const staffNewPassword = randomBytes(24).toString("hex");
const STAFF_NAME = `เจ้าหน้าที่บัญชี ${suffix}`;
const STAFF_RENAMED = `เจ้าหน้าที่แก้ชื่อ ${suffix}`;

let prisma: ReturnType<typeof createDatabaseClient>;
let staffId: number;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("อีเมลผู้ดูแลระบบ").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
}

const sidebar = (page: Page) => page.getByRole("complementary", { name: "เมนูผู้ดูแล" });

test.beforeAll(async () => {
  prisma = createDatabaseClient();
  await prisma.adminUser.create({ data: { username: `audit-admin-${suffix}`, email: adminEmail, fullName: `ผู้ดูแลตรวจประวัติ ${suffix}`, passwordHash: await hashPassword(adminPassword), role: "ADMIN" } });
  staffId = (await prisma.adminUser.create({ data: { username: `audit-staff-${suffix}`, email: staffEmail, fullName: STAFF_NAME, passwordHash: await hashPassword(staffPassword), role: "EMPLOYEE" } })).userId;
});

test.afterAll(async () => {
  const ids = (await prisma.adminUser.findMany({ where: { email: { in: [adminEmail, staffEmail, staffNewEmail] } }, select: { userId: true } })).map((row) => row.userId);
  await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { targetTable: "admin_users", targetId: { in: ids.map(String) } }] } });
  await prisma.adminSession.deleteMany({ where: { userId: { in: ids } } });
  await prisma.adminUser.deleteMany({ where: { userId: { in: ids } } });
  await prisma.$disconnect();
});

test("an employee manages their own account; other devices are signed out on a password change", async ({ page, browser }) => {
  // A second device, signed in first.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await signIn(other, staffEmail, staffPassword);

  await signIn(page, staffEmail, staffPassword);
  await expect(sidebar(page).getByRole("link", { name: "ประวัติการใช้งานระบบ" })).toHaveCount(0); // admin only
  await sidebar(page).getByRole("link", { name: "บัญชีของฉัน" }).click();
  await expect(page.getByRole("heading", { name: "บัญชีของฉัน", level: 1 })).toBeVisible();
  await expect(page.getByText("ยังเข้าสู่ระบบอยู่อีก")).toContainText("1 เครื่อง");

  // Rename: the top bar follows.
  const profile = page.locator("form", { has: page.getByRole("heading", { name: "ข้อมูลบัญชี" }) });
  await profile.getByLabel("ชื่อ–นามสกุล").fill(STAFF_RENAMED);
  await profile.getByRole("button", { name: "บันทึกข้อมูล" }).click();
  await expectToast(page, "บันทึกข้อมูลบัญชีแล้ว");
  await expect(page.locator(".admin-topbar-user")).toContainText(STAFF_RENAMED);

  // Changing the email asks for the current password.
  const passwordForEmail = profile.getByLabel("รหัสผ่านปัจจุบัน (ยืนยันการเปลี่ยนอีเมล)");
  await expect(passwordForEmail).toHaveCount(0);
  await profile.getByLabel("อีเมล (ใช้เข้าสู่ระบบ)").fill(staffNewEmail);
  await passwordForEmail.fill("not-my-password");
  await profile.getByRole("button", { name: "บันทึกข้อมูล" }).click();
  await expectToast(page, /รหัสผ่านปัจจุบันไม่ถูกต้อง/);
  await passwordForEmail.fill(staffPassword);
  await profile.getByRole("button", { name: "บันทึกข้อมูล" }).click();
  await expectToast(page, `บันทึกแล้ว ครั้งต่อไปให้เข้าสู่ระบบด้วย ${staffNewEmail}`);
  await expect(passwordForEmail).toHaveCount(0);

  // Password: a wrong current password is refused, the right one works and signs out the other device.
  const passwordForm = page.locator("form", { has: page.getByRole("heading", { name: "เปลี่ยนรหัสผ่าน" }) });
  await passwordForm.getByLabel("รหัสผ่านปัจจุบัน").fill("wrong-password-1");
  await passwordForm.getByLabel("รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)").fill(staffNewPassword);
  await passwordForm.getByLabel("ยืนยันรหัสผ่านใหม่").fill(staffNewPassword);
  await passwordForm.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }).click();
  await expectToast(page, "รหัสผ่านปัจจุบันไม่ถูกต้อง");
  await passwordForm.getByLabel("รหัสผ่านปัจจุบัน").fill(staffPassword);
  await passwordForm.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }).click();
  await expectToast(page, "เปลี่ยนรหัสผ่านแล้ว และออกจากระบบอุปกรณ์อื่น 1 เครื่อง");
  await expect(passwordForm.getByLabel("รหัสผ่านปัจจุบัน")).toHaveValue("");
  await expect(page.getByText("เข้าสู่ระบบอยู่ที่อุปกรณ์นี้เท่านั้น")).toBeVisible();
  const saved = await prisma.adminUser.findUniqueOrThrow({ where: { userId: staffId } });
  expect(saved.fullName).toBe(STAFF_RENAMED);
  expect(saved.email).toBe(staffNewEmail);
  expect(saved.role).toBe("EMPLOYEE");
  expect(await verifyPassword(staffNewPassword, saved.passwordHash)).toBe(true);

  // This device stays signed in; the other one is sent to the login page.
  await page.reload();
  await expect(page.getByRole("heading", { name: "บัญชีของฉัน", level: 1 })).toBeVisible();
  await other.goto("/admin");
  await expect(other).toHaveURL(/\/login/);
  await otherContext.close();

  // My recent activity lists what just happened.
  const activity = page.locator("section", { has: page.getByRole("heading", { name: "การใช้งานล่าสุดของฉัน" }) });
  await expect(activity.getByText("เปลี่ยนรหัสผ่านของตัวเอง")).toBeVisible();
  await expect(activity.getByText("ยืนยันรหัสผ่านปัจจุบันไม่ผ่าน").first()).toBeVisible();
  await page.screenshot({ path: "test-results/account-page.png", fullPage: true });

  // Employees cannot open the audit log.
  await page.goto("/admin/audit");
  await expect(page).toHaveURL(/\/admin$/);
});

test("an admin reads the audit log and filters it", async ({ page }) => {
  await signIn(page, adminEmail, adminPassword);
  await sidebar(page).getByRole("link", { name: "ประวัติการใช้งานระบบ" }).click();
  await expect(page.getByRole("heading", { name: "ประวัติการใช้งานระบบ", level: 1 })).toBeVisible();

  // Only the employee's actions.
  await page.getByLabel("ผู้ดำเนินการ").selectOption({ label: STAFF_RENAMED });
  await page.getByRole("button", { name: "กรอง", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`user=${staffId}`));
  const table = page.getByRole("table", { name: "ประวัติการใช้งานระบบ" });
  const changed = table.getByRole("row").filter({ hasText: "เปลี่ยนรหัสผ่านของตัวเอง" });
  await expect(changed).toHaveCount(1);
  await expect(changed).toContainText(STAFF_RENAMED); // actor and target
  await expect(changed).toContainText("เจ้าหน้าที่");
  await expect(changed).toContainText("ออกจากระบบอุปกรณ์อื่น 1 เครื่อง");
  await expect(table.getByRole("row").filter({ hasText: "แก้ไขข้อมูลบัญชีของตัวเอง" }).first()).toContainText("แก้ไข: อีเมล");
  await expect(table.locator("tr.al-warn").filter({ hasText: "ยืนยันรหัสผ่านปัจจุบันไม่ผ่าน" })).toHaveCount(2);
  await page.screenshot({ path: "test-results/audit-log.png", fullPage: true });

  // Category tabs keep the user filter.
  await page.getByRole("navigation", { name: "กรองตามประเภท" }).getByRole("link", { name: "เข้า–ออกระบบ" }).click();
  await expect(page).toHaveURL(new RegExp(`cat=login.*user=${staffId}|user=${staffId}.*cat=login`));
  await expect(table.getByRole("row").filter({ hasText: "เข้าสู่ระบบ" })).toHaveCount(2);
  await expect(table.getByText("เปลี่ยนรหัสผ่านของตัวเอง")).toHaveCount(0);

  // A date range with nothing in it.
  await page.getByLabel("ตั้งแต่วันที่").fill("2020-01-01");
  await page.getByLabel("ถึงวันที่").fill("2020-01-02");
  await page.getByRole("button", { name: "กรอง", exact: true }).click();
  await expect(page.getByText("ไม่พบประวัติที่ตรงกับตัวกรอง")).toBeVisible();
  await page.getByRole("link", { name: "ล้างตัวกรอง" }).click();
  await expect(page).toHaveURL(/\/admin\/audit$/);

  // The top-bar name opens "my account"; sign out another device from there.
  const otherContext = await page.context().browser()!.newContext();
  const other = await otherContext.newPage();
  await signIn(other, adminEmail, adminPassword);
  await page.getByRole("link", { name: /^บัญชีของฉัน:/ }).click();
  await expect(page.getByRole("heading", { name: "บัญชีของฉัน", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "ออกจากระบบอุปกรณ์อื่น" }).click();
  await confirmModal(page, "ออกจากระบบอุปกรณ์อื่น");
  await expectToast(page, "ออกจากระบบอุปกรณ์อื่น 1 เครื่องแล้ว");
  await expect(page.getByRole("region", { name: "อุปกรณ์ที่เข้าสู่ระบบ" }).getByRole("button")).toBeDisabled();
  await other.goto("/admin");
  await expect(other).toHaveURL(/\/login/);
  await otherContext.close();
});
