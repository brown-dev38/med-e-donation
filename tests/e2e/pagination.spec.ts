import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { hashPassword } from "../../lib/password";

const password = randomBytes(24).toString("hex");
const suffix = randomBytes(6).toString("hex");
const email = `paging-test-${suffix}@example.test`;
const PROGRAM = `หลักสูตรแบ่งหน้า ${suffix}`;
let prisma: ReturnType<typeof createDatabaseClient>;
let userId: number;

test.beforeAll(async () => {
  prisma = createDatabaseClient();
  userId = (await prisma.adminUser.create({ data: { username: `paging-test-${suffix}`, email, fullName: "ผู้ทดสอบแบ่งหน้า", passwordHash: await hashPassword(password), role: "ADMIN" } })).userId;
  await prisma.auditLog.createMany({ data: Array.from({ length: 170 }, (_, index) => ({ userId, action: "VIEW_TAX_ID", targetTable: "donations", targetId: `paging-${index}` })) });
  // Hidden students never reach the public form.
  await prisma.scholarshipStudent.createMany({ data: Array.from({ length: 45 }, (_, index) => ({ fullName: `แบ่งหน้า ${suffix} ${index}`, studentCode: `PG${suffix.slice(0, 6)}${String(index).padStart(2, "0")}`, program: PROGRAM, isActive: false })) });
});

test.afterAll(async () => {
  await prisma.scholarshipStudent.deleteMany({ where: { program: PROGRAM } });
  await prisma.auditLog.deleteMany({ where: { userId } });
  await prisma.adminSession.deleteMany({ where: { userId } });
  await prisma.adminUser.delete({ where: { userId } });
  await prisma.$disconnect();
});

const pager = (page: Page) => page.getByRole("navigation", { name: "เลือกหน้า" });

test("tables have numbered pages, and the role is shown in the header", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("อีเมลผู้ดูแลระบบ").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
  await expect(page.getByRole("banner").getByText("ผู้ดูแลระบบ", { exact: true })).toBeVisible();
  await expect(page.getByText("เข้าสู่ระบบสำเร็จ")).toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/dashboard-new.png", fullPage: true });

  // Through the URL, keeping the filter. 171 rows (one login), 20 per page.
  await page.goto(`/admin/audit?user=${userId}`);
  await expect(pager(page)).toContainText("แสดง 1–20 จาก 171 รายการ");
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await pager(page).getByRole("link", { name: "หน้า 5", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`user=${userId}&page=5`));
  await expect(pager(page).getByRole("link", { name: "หน้า 5", exact: true })).toHaveAttribute("aria-current", "page");
  await pager(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/pagination.png" });
  await pager(page).getByRole("link", { name: "หน้า 9", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(11);
  await page.goto(`/admin/audit?user=${userId}&page=999`); // past the end: the last page
  await expect(pager(page)).toContainText("แสดง 161–171 จาก 171 รายการ");

  // Students keep the program tab.
  await page.goto(`/admin/settings/students?program=${encodeURIComponent(PROGRAM)}`);
  await expect(page.getByRole("link", { name: /ส่งออก Excel.*45 คน/ })).toBeVisible();
  await pager(page).getByRole("link", { name: "หน้าถัดไป" }).click();
  await expect(pager(page)).toContainText("แสดง 21–40 จาก 45 รายการ");
  await expect(page.getByRole("cell", { name: `แบ่งหน้า ${suffix} 20`, exact: true })).toBeVisible();

  // Rows already loaded: pages change in place.
  await page.goto("/admin/account");
  await expect(pager(page)).toContainText("แสดง 1–10 จาก 100 รายการ");
  await pager(page).getByRole("button", { name: "หน้า 10", exact: true }).click();
  await expect(pager(page)).toContainText("แสดง 91–100 จาก 100 รายการ");
  await expect(page).toHaveURL(/\/admin\/account$/);
});
