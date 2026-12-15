import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { encryptTaxId, hashTaxId, maskTaxId } from "../../lib/donor-crypto";
import { hashPassword } from "../../lib/password";
import { confirmModal, expectToast } from "./ui";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const storageRoot = path.resolve(process.env.SLIP_STORAGE_DIR?.trim() || "storage");
const password = randomBytes(24).toString("hex");
const TAG = `จัดการ${randomBytes(3).toString("hex")}`;
let prisma: ReturnType<typeof createDatabaseClient>;
const users: Record<"ADMIN" | "EMPLOYEE", { id: number; email: string }> = {} as never;
let fundId: number;
const donationIds: string[] = [];

function taxIdWithCheckDigit(first12: string) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (13 - i);
  return `${first12}${(11 - (sum % 11)) % 10}`;
}

async function addDonation(name: string, status: "PENDING_SLIP_CHECK" | "WAITING_TREASURY_RD" = "PENDING_SLIP_CHECK", withCertificate = false) {
  const slipFilePath = `slips/e2e/${randomBytes(8).toString("hex")}.png`;
  await mkdir(path.join(storageRoot, "slips/e2e"), { recursive: true });
  await writeFile(path.join(storageRoot, slipFilePath), PNG);
  const taxId = taxIdWithCheckDigit("356010029481");
  const donation = await prisma.donation.create({
    data: {
      referenceNo: `E2E-MG-${randomBytes(4).toString("hex")}`, fundId, donorType: "INDIVIDUAL", donorPrefix: "นาย", donorName: `${name} ${TAG}`,
      taxIdEncrypted: encryptTaxId(taxId), taxIdMasked: maskTaxId(taxId), taxIdHash: hashTaxId(taxId),
      phone: "0812345678", email: "manage-e2e@example.test", amount: "700.00", verificationStatus: status,
      transferDate: new Date("2026-11-21T00:00:00Z"), transferTime: new Date(`1970-01-01T08:${String(donationIds.length).padStart(2, "0")}:00Z`), slipFilePath,
    },
  });
  donationIds.push(donation.donationId);
  if (withCertificate) {
    const runningSeq = 900000 + Math.floor(Math.random() * 99999);
    await prisma.acknowledgementCertificate.create({ data: { donationId: donation.donationId, fiscalYearBe: 2570, runningSeq, documentNo: `MEDUP-70/${runningSeq}`, issuedBy: users.ADMIN.id } });
  }
  return donation;
}

async function signIn(page: Page, role: "ADMIN" | "EMPLOYEE") {
  await page.goto("/login");
  await page.getByLabel("อีเมลผู้ดูแลระบบ").fill(users[role].email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
}

test.beforeAll(async () => {
  prisma = createDatabaseClient();
  for (const role of ["ADMIN", "EMPLOYEE"] as const) {
    const suffix = randomBytes(6).toString("hex");
    const email = `manage-${role.toLowerCase()}-${suffix}@example.test`;
    const user = await prisma.adminUser.create({ data: { username: `manage-${suffix}`, email, fullName: `ผู้ทดสอบ ${role}`, passwordHash: await hashPassword(password), role } });
    users[role] = { id: user.userId, email };
  }
  fundId = (await prisma.scholarshipFund.create({ data: { fundCode: `E2E_MANAGE_${randomBytes(4).toString("hex").toUpperCase()}`, fundNameTh: "ทุนทดสอบการจัดการ", bankAccountNo: "999-9-99999-9", isActive: false } })).fundId;
});

test.afterAll(async () => {
  await prisma.acknowledgementCertificate.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.adminNotification.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.donation.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
  for (const user of Object.values(users)) {
    await prisma.auditLog.deleteMany({ where: { userId: user.id } });
    await prisma.adminSession.deleteMany({ where: { userId: user.id } });
    await prisma.adminUser.delete({ where: { userId: user.id } });
  }
  await prisma.$disconnect();
});

test("admin changes a status with a reason, and deletes a donation after typing its reference", async ({ page }) => {
  const confirmed = await addDonation("เปลี่ยนสถานะ", "WAITING_TREASURY_RD", true);
  const toDelete = await addDonation("ลบทิ้ง");
  await signIn(page, "ADMIN");

  await page.goto(`/admin/donations/${confirmed.donationId}`);
  const panel = page.getByRole("region", { name: "จัดการรายการ (ผู้ดูแลระบบ)" });
  await panel.getByLabel("เปลี่ยนสถานะ").selectOption("PENDING_SLIP_CHECK");
  await expect(panel).toContainText("เลขที่ใบอนุโมทนาบัตรเดิมจะถูกเก็บไว้");
  await panel.getByLabel("เหตุผล", { exact: true }).fill("กดยืนยันรับเงินผิดรายการ");
  await panel.getByRole("button", { name: "บันทึกสถานะ" }).click();
  await confirmModal(page, "เปลี่ยนสถานะ");
  await expectToast(page, "เปลี่ยนสถานะแล้ว");
  await expect(page.getByRole("button", { name: `ตรวจสลิป ${confirmed.referenceNo}` })).toBeVisible();
  let saved = await prisma.donation.findUniqueOrThrow({ where: { donationId: confirmed.donationId }, include: { certificate: true } });
  expect(saved.verificationStatus).toBe("PENDING_SLIP_CHECK");
  expect(saved.certificate).not.toBeNull(); // kept for the next confirmation
  await expect(page.getByRole("cell", { name: /ผู้ดูแลเปลี่ยนสถานะ.*กดยืนยันรับเงินผิดรายการ/ })).toBeVisible();

  // Confirming again reuses the same certificate number.
  const documentNo = saved.certificate!.documentNo;
  await page.getByRole("button", { name: `ตรวจสลิป ${confirmed.referenceNo}` }).click();
  const modal = page.locator(".rv-modal");
  for (const label of [/ยอดเงินและวัน–เวลา/, /ชื่อผู้บริจาคตรงกับ/, /เลขผู้เสียภาษี 13 หลักถูกต้อง/]) await modal.getByLabel(label).check();
  await modal.getByRole("button", { name: "ยืนยันรับเงินและออกใบอนุโมทนาบัตร" }).click();
  await confirmModal(page, "ยืนยันรับเงิน");
  await expect(modal.getByRole("heading", { name: `ออกใบอนุโมทนาบัตรเลขที่ ${documentNo}` })).toBeVisible({ timeout: 30_000 });

  // From the detail page: rebuild the PDF, download it to attach, then record the email as sent.
  await modal.locator(".ant-modal-footer").getByRole("button", { name: "ปิด" }).click();
  await page.getByRole("button", { name: "ส่งอีเมลใบอนุโมทนาบัตร" }).click();
  const mail = page.locator(".em-modal");
  await expect(mail.getByLabel("ผู้รับ", { exact: true })).toHaveValue("manage-e2e@example.test");
  await mail.getByRole("button", { name: "สร้าง PDF ใหม่" }).click();
  await expectToast(page, "สร้าง PDF ใหม่แล้ว");
  const pdfDownload = page.waitForEvent("download");
  await mail.getByRole("link", { name: "ดาวน์โหลด PDF" }).click();
  expect((await pdfDownload).suggestedFilename()).toMatch(/\.pdf$/);
  await mail.getByRole("button", { name: "บันทึกว่าส่งแล้ว" }).click();
  await expectToast(page, "บันทึกว่าส่งอีเมลแล้ว");
  saved = await prisma.donation.findUniqueOrThrow({ where: { donationId: confirmed.donationId }, include: { certificate: true } });
  expect(saved.certificate?.emailSentStatus).toBe("SENT");

  // The button now offers a resend, and the dialog says when and how it was sent.
  await page.getByRole("button", { name: "ส่งอีเมลอีกครั้ง" }).click();
  await expect(mail.getByRole("note")).toContainText("เจ้าหน้าที่กดบันทึกว่าส่งเอง");
  await expect(mail.getByRole("button", { name: "บันทึกว่าส่งอีกครั้งแล้ว" })).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/admin-email-resend.png" });

  // With automatic sending chosen, that is the first option (not pressed here: it could send real email).
  const before = await prisma.certificateSetting.findUnique({ where: { settingId: 1 } });
  if (before) {
    await prisma.certificateSetting.update({ where: { settingId: 1 }, data: { emailAutoSend: true } });
    try {
      await mail.locator(".em-footer").getByRole("button", { name: "ปิด" }).click();
      await page.getByRole("button", { name: "ส่งอีเมลอีกครั้ง" }).click();
      await expect(mail.getByRole("radio", { name: /ส่งอัตโนมัติ/ })).toBeChecked();
      await expect(mail.getByRole("button", { name: "ส่งอีเมลเลย" })).toBeVisible();
      await mail.getByRole("radio", { name: /ส่งเอง/ }).check();
      await expect(mail.getByRole("button", { name: "คัดลอกเนื้อหา" })).toBeVisible();
    } finally {
      await prisma.certificateSetting.update({ where: { settingId: 1 }, data: { emailAutoSend: before.emailAutoSend, updatedAt: before.updatedAt } });
    }
  }

  // Delete: needs a reason and the typed reference number.
  await page.goto(`/admin/donations/${toDelete.donationId}`);
  const deleteButton = panel.getByRole("button", { name: "ลบรายการถาวร" });
  await panel.getByLabel("เหตุผลที่ลบ").fill("ผู้บริจาคส่งข้อมูลซ้ำ");
  await expect(deleteButton).toBeDisabled();
  await panel.getByLabel(/พิมพ์เลขอ้างอิง/).fill(toDelete.referenceNo);
  await deleteButton.click();
  await confirmModal(page, "ลบถาวร");
  await expect(page).toHaveURL(/\/admin\/donations\?deleted=/, { timeout: 20_000 });
  await expect(page.getByText(`ลบรายการ ${toDelete.referenceNo} แล้ว`)).toBeVisible();
  expect(await prisma.donation.findUnique({ where: { donationId: toDelete.donationId } })).toBeNull();
  expect(existsSync(path.join(storageRoot, toDelete.slipFilePath))).toBe(false);
  const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "DELETE_DONATION", targetId: toDelete.donationId } });
  expect(log.details).toMatchObject({ reason: "ผู้บริจาคส่งข้อมูลซ้ำ", referenceNo: toDelete.referenceNo });
});

test("employees cannot change or delete donations", async ({ page }) => {
  const donation = await addDonation("พนักงานดู");
  await signIn(page, "EMPLOYEE");
  await page.goto(`/admin/donations/${donation.donationId}`);
  await expect(page.getByRole("heading", { name: donation.referenceNo })).toBeVisible();
  await expect(page.getByRole("region", { name: "จัดการรายการ (ผู้ดูแลระบบ)" })).toHaveCount(0);
});

test("search updates the list while typing, without reloading the page", async ({ page }) => {
  const first = await addDonation("ค้นหาแอปเปิล");
  const second = await addDonation("ค้นหามะม่วง");
  await signIn(page, "ADMIN");
  await page.goto("/admin/donations?status=ALL");
  await page.evaluate(() => { (window as Window & { __noReload?: boolean }).__noReload = true; });
  const search = page.getByRole("searchbox", { name: "ค้นหา" });
  await search.pressSequentially(TAG, { delay: 20 });
  await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(TAG)}`));
  await expect(page.getByRole("link", { name: `เปิดรายการ ${first.referenceNo}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `เปิดรายการ ${second.referenceNo}` })).toBeVisible();
  await search.fill("ค้นหามะม่วง");
  await expect(page.getByRole("link", { name: `เปิดรายการ ${first.referenceNo}` })).toHaveCount(0);
  await expect(page.getByRole("link", { name: `เปิดรายการ ${second.referenceNo}` })).toBeVisible();
  await expect(search).toBeFocused();
  expect(await page.evaluate(() => (window as Window & { __noReload?: boolean }).__noReload)).toBe(true);
});
