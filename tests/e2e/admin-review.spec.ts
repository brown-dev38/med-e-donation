import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { confirmModal, expectToast } from "./ui";
import { encryptTaxId, hashTaxId, maskTaxId } from "../../lib/donor-crypto";
import { hashPassword } from "../../lib/password";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const storageRoot = path.resolve(process.env.SLIP_STORAGE_DIR?.trim() || "storage");
const password = randomBytes(24).toString("hex");
const CHECKS = [/ยอดเงินและวัน–เวลา/, /ชื่อผู้บริจาคตรงกับ/, /เลขผู้เสียภาษี 13 หลักถูกต้อง/];

let prisma: ReturnType<typeof createDatabaseClient>;
let userId: number;
let email: string;
let fundId: number;
const donationIds: string[] = [];
const slipPaths: string[] = [];

function taxIdWithCheckDigit(first12: string) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (13 - i);
  return `${first12}${(11 - (sum % 11)) % 10}`;
}

async function createDonation(suffix: string, taxId: string, email: string | null = "review-e2e@example.test") {
  const slipFilePath = `slips/e2e/${randomBytes(8).toString("hex")}.png`;
  await mkdir(path.join(storageRoot, "slips/e2e"), { recursive: true });
  await writeFile(path.join(storageRoot, slipFilePath), PNG);
  slipPaths.push(slipFilePath);
  const donation = await prisma.donation.create({
    data: {
      referenceNo: `E2E-${suffix}-${randomBytes(4).toString("hex")}`,
      fundId, donorType: "INDIVIDUAL", donorPrefix: "นาย", donorName: `ผู้ทดสอบ ${suffix}`,
      taxIdEncrypted: encryptTaxId(taxId), taxIdMasked: maskTaxId(taxId), taxIdHash: hashTaxId(taxId),
      phone: "0812345678", email, amount: "1500.00",
      transferDate: new Date("2026-11-01T00:00:00Z"), transferTime: new Date(`1970-01-01T10:${String(donationIds.length).padStart(2, "0")}:00Z`),
      slipFilePath, slipFileHash: randomBytes(32).toString("hex"),
    },
  });
  donationIds.push(donation.donationId);
  return donation;
}

/** Deletes development outbox messages addressed to the test donor. */
async function removeOutboxMail(recipient: string) {
  const outbox = path.join(storageRoot, "outbox");
  const files = await readdir(outbox).catch(() => [] as string[]);
  for (const file of files) {
    const content = await readFile(path.join(outbox, file), "utf8").catch(() => "");
    if (content.includes(recipient)) await rm(path.join(outbox, file), { force: true });
  }
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("อีเมลผู้ดูแลระบบ").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  // The first visit compiles /admin in development, which can take a while.
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
}

test.beforeAll(async () => {
  prisma = createDatabaseClient();
  const suffix = randomBytes(6).toString("hex");
  email = `review-test-${suffix}@example.test`;
  const user = await prisma.adminUser.create({ data: { username: `review-test-${suffix}`, email, fullName: "ผู้ตรวจทดสอบ", passwordHash: await hashPassword(password), role: "ADMIN" } });
  userId = user.userId;
  const fund = await prisma.scholarshipFund.create({ data: { fundCode: `E2E_REVIEW_${suffix.toUpperCase()}`, fundNameTh: "ทุนทดสอบการตรวจสลิป", bankAccountNo: "999-9-99999-9", isActive: false } });
  fundId = fund.fundId;
});

test.afterAll(async () => {
  const items = await prisma.edonationExportItem.findMany({ where: { donationId: { in: donationIds } }, select: { batchId: true } });
  await prisma.edonationExportBatch.deleteMany({ where: { batchId: { in: [...new Set(items.map((item) => item.batchId))] } } }); // items cascade
  const certificates = await prisma.acknowledgementCertificate.findMany({ where: { donationId: { in: donationIds } }, select: { pdfFilePath: true } });
  for (const certificate of certificates) if (certificate.pdfFilePath) await rm(path.join(storageRoot, certificate.pdfFilePath), { force: true });
  await removeOutboxMail("review-e2e@example.test");
  await prisma.acknowledgementCertificate.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.adminNotification.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.auditLog.deleteMany({ where: { userId } });
  await prisma.donation.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
  await prisma.adminSession.deleteMany({ where: { userId } });
  await prisma.adminUser.delete({ where: { userId } });
  for (const slip of slipPaths) await rm(path.join(storageRoot, slip), { force: true });
  await prisma.$disconnect();
});

test("slip images require an admin session", async ({ request }) => {
  const donation = await createDonation("anon", taxIdWithCheckDigit("110170023070"));
  const response = await request.get(`/admin/slips/${donation.donationId}`);
  expect(response.status()).toBe(401);
});

test("staff confirm a payment in the modal, then email, download and export from the pop-up; then confirm the RD submission", async ({ page }) => {
  const taxId = taxIdWithCheckDigit("356010029481");
  const donation = await createDonation("approve", taxId);
  await signIn(page);
  await page.getByRole("complementary", { name: "เมนูผู้ดูแล" }).getByRole("link", { name: /^รายการบริจาค/ }).click();
  await expect(page.getByRole("heading", { name: "ตรวจสอบรายการบริจาค" })).toBeVisible();
  await page.getByRole("button", { name: `ตรวจสลิป ${donation.referenceNo}` }).click();

  // Step 1 happens in a modal: slip, facts table and the checklist.
  const modal = page.locator(".rv-modal");
  await expect(modal.getByText(`ตรวจสลิป · ${donation.referenceNo}`)).toBeVisible();
  const slip = modal.getByRole("img", { name: /สลิปโอนเงินของรายการ/ });
  await expect(slip).toBeVisible();
  await expect.poll(() => slip.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const taxIdField = modal.locator(".admin-taxid");
  await expect(taxIdField).toContainText(maskTaxId(taxId));
  await modal.getByRole("button", { name: "แสดงเลขเต็ม" }).click();
  await expect(taxIdField).toContainText(taxId);

  const confirmPayment = modal.getByRole("button", { name: "ยืนยันรับเงินและออกใบอนุโมทนาบัตร" });
  await expect(confirmPayment).toBeDisabled();
  for (const label of CHECKS) await modal.getByLabel(label).check();
  await page.waitForTimeout(300); // let the modal finish opening before the screenshot
  await page.screenshot({ path: "test-results/admin-review-modal.png" });
  await confirmPayment.click();
  await confirmModal(page, "ยืนยันรับเงิน");
  await expectToast(page, /ยืนยันรับเงินแล้ว ออกเลขที่ใบอนุโมทนาบัตร MEDUP-/);

  // The pop-up stays open although the row left the "รอตรวจสลิป" list. No email was sent yet.
  await expect(modal.getByText("ยืนยันรับเงินเรียบร้อย")).toBeVisible({ timeout: 30_000 });
  await expect(modal.getByRole("heading", { name: /ออกใบอนุโมทนาบัตรเลขที่ MEDUP-\d{2}\/\d{4,}/ })).toBeVisible();
  await expect(page.getByRole("button", { name: `ตรวจสลิป ${donation.referenceNo}` })).toHaveCount(0);
  let saved = await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId }, include: { certificate: true } });
  expect(saved.verificationStatus).toBe("WAITING_TREASURY_RD");
  expect(saved.slipVerifiedBy).toBe(userId);
  expect(saved.certificate?.emailSentStatus).toBe("PENDING");
  expect(saved.certificate?.pdfFilePath).toMatch(/^certificates\/\d{4}\/MEDUP-\d{2}-\d{4,}\.pdf$/);
  await page.screenshot({ path: "test-results/admin-paid-popup.png" });

  await modal.getByRole("button", { name: "ส่งอีเมล", exact: true }).click();
  await expectToast(page, "ส่งอีเมลถึง review-e2e@example.test แล้ว");
  await expect(modal.getByRole("button", { name: /ส่งแล้ว/ })).toBeVisible();
  saved = await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId }, include: { certificate: true } });
  expect(saved.certificate?.emailSentStatus).toBe("SENT");

  const pdfDownload = page.waitForEvent("download");
  await modal.getByRole("link", { name: "ดาวน์โหลด", exact: true }).click();
  const pdf = await readFile(await (await pdfDownload).path());
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  await writeFile("test-results/certificate-e2e.pdf", pdf);

  const excelDownload = page.waitForEvent("download");
  await modal.getByRole("button", { name: "Excel", exact: true }).click();
  await confirmModal(page, "ส่งออก Excel");
  expect((await excelDownload).suggestedFilename()).toMatch(/^e-donation-EXP-\d{6}-\d{2,}\.xlsx$/);
  await expect.poll(async () => (await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId } })).edonationExportStatus).toBe("EXPORTED");
  const actions = (await prisma.auditLog.findMany({ where: { targetId: donation.donationId } })).map((log) => log.action).sort();
  expect(actions).toEqual(["APPROVE_SLIP", "DOWNLOAD_CERTIFICATE", "SEND_CERTIFICATE_EMAIL", "VIEW_TAX_ID"]);
  await modal.locator(".ant-modal-footer").getByRole("button", { name: "ปิด" }).click();
  await expect(modal).toBeHidden();

  // Step 2, also in the modal, from the "รอยืนยันกองคลัง" tab; the certificate stays downloadable from the table.
  await page.getByRole("navigation", { name: "กรองตามสถานะ" }).getByRole("link", { name: /^รอยืนยันกองคลัง/ }).click();
  await expect(page.getByRole("link", { name: `ดาวน์โหลดใบอนุโมทนาบัตร ${donation.referenceNo}` })).toBeVisible();
  await page.getByRole("button", { name: `ยืนยันนำส่งสรรพากร ${donation.referenceNo}` }).click();
  const confirmRd = modal.getByRole("button", { name: "ยืนยันนำส่งสรรพากร", exact: true });
  await expect(confirmRd).toBeDisabled();
  await modal.getByLabel(/คีย์ข้อมูลเข้าระบบ e-Donation กรมสรรพากรเรียบร้อย/).check();
  await confirmRd.click();
  await confirmModal(page, "ยืนยัน");
  await expectToast(page, "ยืนยันนำส่งสรรพากรแล้ว");
  await expect(modal.getByText("ยืนยันนำส่งสรรพากรเรียบร้อย")).toBeVisible({ timeout: 30_000 });
  expect((await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId } })).rdConfirmEmailSentAt).toBeNull();
  await modal.getByRole("button", { name: "ส่งข้อความยืนยัน" }).click();
  await expectToast(page, "ส่งอีเมลถึง review-e2e@example.test แล้ว");
  await expect(modal.getByRole("button", { name: /ส่งแล้ว/ })).toBeVisible();
  const completed = await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId } });
  expect(completed.verificationStatus).toBe("COMPLETED_RD");
  expect(completed.rdSubmittedBy).toBe(userId);
  expect(completed.rdConfirmEmailSentAt).not.toBeNull();
  await page.screenshot({ path: "test-results/admin-rd-popup.png" });
});

test("a donor without email: the pop-up offers the PDF download instead of email", async ({ page }) => {
  const donation = await createDonation("noemail", taxIdWithCheckDigit("110170023070"), null);
  await signIn(page);
  await page.goto(`/admin/donations/${donation.donationId}`);
  await page.getByRole("button", { name: `ตรวจสลิป ${donation.referenceNo}` }).click();
  const modal = page.locator(".rv-modal");
  for (const label of CHECKS) await modal.getByLabel(label).check();
  await modal.getByRole("button", { name: "ยืนยันรับเงินและออกใบอนุโมทนาบัตร" }).click();
  await confirmModal(page, "ยืนยันรับเงิน");
  await expect(modal.getByText(/ผู้บริจาคไม่ได้ระบุอีเมล/)).toBeVisible({ timeout: 30_000 });
  await expect(modal.getByRole("button", { name: "ส่งอีเมล", exact: true })).toBeDisabled();
  await expect(modal.getByRole("link", { name: "ดาวน์โหลด", exact: true })).toBeVisible();
});

test("a new donation appears in an open list without reloading", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/donations");
  await expect(page.getByRole("heading", { name: "ตรวจสอบรายการบริจาค" })).toBeVisible();
  await page.waitForTimeout(1_500); // let the first version check record the current state
  const donation = await createDonation("live", taxIdWithCheckDigit("310050012345"));
  await expect(page.getByRole("button", { name: `ตรวจสลิป ${donation.referenceNo}` })).toBeVisible({ timeout: 25_000 });
  await expectToast(page, /มีรายการบริจาคใหม่รอตรวจสลิป/);
});

test("staff reject a slip with a reason", async ({ page }) => {
  const donation = await createDonation("reject", taxIdWithCheckDigit("310050012345"));
  await signIn(page);
  await page.goto(`/admin/donations/${donation.donationId}`);
  await page.getByRole("button", { name: `ตรวจสลิป ${donation.referenceNo}` }).click();
  const modal = page.locator(".rv-modal");
  await modal.getByRole("button", { name: "ไม่อนุมัติ", exact: true }).click();
  await modal.getByLabel(/เหตุผลที่ไม่อนุมัติ/).fill("ไม่พบยอดเงินเข้าใน Book Bank");
  await modal.getByRole("button", { name: "บันทึกว่าไม่อนุมัติ" }).click();
  await confirmModal(page, "ไม่อนุมัติ");
  await expectToast(page, "บันทึกว่าไม่อนุมัติแล้ว");
  await expect(modal).toBeHidden();
  await expect(page.getByText("ไม่พบยอดเงินเข้าใน Book Bank")).toBeVisible();
  const saved = await prisma.donation.findUniqueOrThrow({ where: { donationId: donation.donationId } });
  expect(saved.verificationStatus).toBe("REJECTED");
  expect(saved.rejectionReason).toBe("ไม่พบยอดเงินเข้าใน Book Bank");
});

test("admin deletes a donation from the list and stays on the same tab", async ({ page }) => {
  const donation = await createDonation("delete", taxIdWithCheckDigit("310050054321"));
  await signIn(page);
  await page.goto(`/admin/donations?q=${encodeURIComponent(donation.referenceNo)}`);
  const row = page.getByRole("row").filter({ hasText: donation.referenceNo });
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: `ลบ ${donation.referenceNo}` }).click();
  const dialog = page.getByRole("dialog", { name: `ลบรายการ ${donation.referenceNo}?` });
  await expect(dialog).toContainText("1,500.00 บาท");
  const submit = dialog.getByRole("button", { name: "ลบถาวร" });
  await dialog.getByLabel("เหตุผลที่ลบ").fill("ผู้บริจาคส่งข้อมูลซ้ำ");
  await expect(submit).toBeDisabled(); // the reference number must be typed first
  await dialog.getByLabel(/พิมพ์เลขอ้างอิง/).fill(donation.referenceNo);
  await submit.click();

  await expectToast(page, `ลบรายการ ${donation.referenceNo} แล้ว`);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`q=${donation.referenceNo}`)); // same tab and search, no redirect
  await expect(row).toHaveCount(0);
  expect(await prisma.donation.count({ where: { donationId: donation.donationId } })).toBe(0);
  const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "DELETE_DONATION", targetId: donation.donationId } });
  expect(log.details).toMatchObject({ reason: "ผู้บริจาคส่งข้อมูลซ้ำ", referenceNo: donation.referenceNo });
});

test("employees do not see the delete button", async ({ page }) => {
  const donation = await createDonation("nodelete", taxIdWithCheckDigit("310050067890"));
  await prisma.adminUser.update({ where: { userId }, data: { role: "EMPLOYEE" } });
  try {
    await signIn(page);
    await page.goto(`/admin/donations?q=${encodeURIComponent(donation.referenceNo)}`);
    const row = page.getByRole("row").filter({ hasText: donation.referenceNo });
    await expect(row.getByRole("link", { name: `เปิดรายการ ${donation.referenceNo}` })).toBeVisible();
    await expect(row.getByRole("button", { name: `ลบ ${donation.referenceNo}` })).toHaveCount(0);
  } finally {
    await prisma.adminUser.update({ where: { userId }, data: { role: "ADMIN" } });
  }
});
