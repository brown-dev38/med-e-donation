import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { confirmModal, expectToast } from "./ui";

// 1×1 transparent PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const storageRoot = path.resolve(process.env.SLIP_STORAGE_DIR?.trim() || "storage");

let prisma: ReturnType<typeof createDatabaseClient>;
let fundId: number;
let fundCode: string;

function taxIdWithCheckDigit(first12: string) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (13 - i);
  return `${first12}${(11 - (sum % 11)) % 10}`;
}

const bangkokToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

test.beforeAll(() => { prisma = createDatabaseClient(); });

test.beforeEach(async () => {
  fundCode = `E2E_${randomBytes(6).toString("hex").toUpperCase()}`;
  const fund = await prisma.scholarshipFund.create({
    data: { fundCode, fundNameTh: "ทุนทดสอบระบบ (ระบุชื่อนิสิต)", fundDescription: "สร้างโดย e2e test", requiresStudentName: true, bankAccountNo: "999-9-99999-9", isActive: true },
  });
  fundId = fund.fundId;
});

test.afterEach(async () => {
  const donations = await prisma.donation.findMany({ where: { fundId }, select: { donationId: true, slipFilePath: true } });
  for (const donation of donations) await rm(path.join(storageRoot, donation.slipFilePath), { force: true });
  await prisma.adminNotification.deleteMany({ where: { donationId: { in: donations.map((d) => d.donationId) } } });
  await prisma.donation.deleteMany({ where: { fundId } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
});

test.afterAll(() => prisma.$disconnect());

/**
 * The recipient field depends on the database: a searchable list when admins have listed students,
 * a free-text field otherwise. Fills whichever is shown and returns the name that will be saved.
 */
async function chooseStudent(page: Page) {
  const picker = page.getByRole("combobox", { name: "เลือกนิสิตผู้รับทุน" });
  if (await picker.count()) {
    await picker.click();
    const first = page.getByRole("option").first();
    const name = (await first.locator("strong").textContent())!.trim();
    await first.click();
    await expect(page.locator(".sp-selected")).toContainText(name);
    return name;
  }
  await page.getByLabel("ชื่อ–นามสกุลนิสิตผู้รับทุน").fill("นิสิต ทดสอบ");
  return "นิสิต ทดสอบ";
}

test("donor submits the form with a slip and receives a reference number", async ({ page }) => {
  await page.goto(`/?fund=${fundCode}`);
  await expect(page.getByRole("heading", { name: "แบบฟอร์มบริจาคทุนการศึกษา" })).toBeVisible();
  await expect(page.getByText("999-9-99999-9")).toBeVisible();

  // Empty submit shows errors and keeps the donor on the form.
  await page.getByRole("button", { name: "ยืนยันการบริจาค" }).click();
  await expect(page.locator(".donate-alert")).toContainText("กรุณาตรวจสอบข้อมูล");
  await expectToast(page, "กรุณาตรวจสอบข้อมูลให้ครบถ้วน");
  await expect(page.getByRole("dialog")).toHaveCount(0); // invalid forms never reach the confirm modal
  await expect(page.locator("#studentRecipientName-error")).toBeVisible();
  await expect(page.locator("#slip-error")).toBeVisible();
  await page.screenshot({ path: "test-results/donate-errors.png", fullPage: true });

  const taxId = taxIdWithCheckDigit("110170023070");
  const studentName = await chooseStudent(page);
  await page.getByRole("button", { name: "1,000 ฿" }).click();
  await expect(page.getByLabel("หรือระบุจำนวนเงินเอง")).toHaveValue("1000");
  // The prefix accepts typed text as well as the suggestions.
  await page.getByLabel("คำนำหน้า").fill("ผศ.ดร.");
  await page.locator("#donorName").fill("ผู้บริจาค ทดสอบ");
  await page.getByLabel("เลขประจำตัวผู้เสียภาษี").fill(taxId);
  await page.getByLabel("เบอร์โทรศัพท์").fill("081-234-5678");
  await page.getByLabel("อีเมลสำหรับรับใบอนุโมทนาบัตร").fill("donor-e2e@example.test");
  await page.getByLabel("วันที่โอนเงิน").fill(bangkokToday());
  await page.getByLabel("เวลาที่โอนเงิน").fill("00:00");
  await page.locator("#slip").setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByAltText("ตัวอย่างสลิปโอนเงินที่เลือก")).toBeVisible();
  // Consent is ticked by default; unticking it still blocks the submission.
  const consent = page.getByLabel(/ข้าพเจ้ายินยอม/);
  await expect(consent).toBeChecked();
  await consent.uncheck();
  await page.getByRole("button", { name: "ยืนยันการบริจาค" }).click();
  await expect(page.locator("#pdpaConsent-error")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await consent.check();
  await expect(page.locator(".donate-alert")).toHaveCount(0);
  await page.screenshot({ path: "test-results/donate-filled.png", fullPage: true });

  // The confirm modal summarises the donation; going back to edit sends nothing.
  await page.getByRole("button", { name: "ยืนยันการบริจาค" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("1,000.00 บาท");
  await expect(dialog).toContainText("ผศ.ดร. ผู้บริจาค ทดสอบ");
  await expect(dialog).toContainText("donor-e2e@example.test");
  await page.waitForTimeout(300); // let the modal finish opening before the screenshot
  await page.screenshot({ path: "test-results/donate-confirm.png" });
  await dialog.getByRole("button", { name: "กลับไปแก้ไข" }).click();
  await expect(dialog).toBeHidden();
  expect(await prisma.donation.count({ where: { fundId } })).toBe(0);

  await page.getByRole("button", { name: "ยืนยันการบริจาค" }).click();
  await confirmModal(page, "ยืนยันและส่งข้อมูล");
  await expect(page.getByRole("heading", { name: "ได้รับข้อมูลการบริจาคเรียบร้อยแล้ว" })).toBeVisible({ timeout: 15_000 });
  await expectToast(page, /ส่งข้อมูลการบริจาคเรียบร้อยแล้ว เลขอ้างอิง MEDUP-/);
  const reference = (await page.locator(".donate-reference").textContent())!;
  expect(reference).toMatch(/^MEDUP-\d{8}-\d{3,}$/);
  await page.screenshot({ path: "test-results/donate-success.png", fullPage: true });

  // The donor can save a PDF record of the submission; the link is signed, so a guessed one fails.
  const receiptDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "บันทึกหลักฐานเป็น PDF" }).click();
  const receipt = await receiptDownload;
  expect(receipt.suggestedFilename()).toBe(`${reference}-receipt.pdf`);
  const receiptBytes = await readFile(await receipt.path());
  expect(receiptBytes.subarray(0, 4).toString()).toBe("%PDF");
  await writeFile("test-results/donate-receipt.pdf", receiptBytes);
  expect((await page.request.get(`/donate/receipt?t=${encodeURIComponent(reference)}`)).status()).toBe(404);

  const donation = await prisma.donation.findUniqueOrThrow({ where: { referenceNo: reference }, include: { notifications: true } });
  expect(donation.fundId).toBe(fundId);
  expect(donation.studentRecipientName).toBe(studentName);
  expect(donation.donorPrefix).toBe("ผศ.ดร.");
  expect(donation.amount.toFixed(2)).toBe("1000.00");
  expect(donation.phone).toBe("0812345678");
  expect(donation.taxIdMasked).toBe(`${taxId.slice(0, 5)}xxxx${taxId.slice(-4)}`);
  expect(donation.taxIdEncrypted).not.toContain(taxId);
  expect(donation.verificationStatus).toBe("PENDING_SLIP_CHECK");
  expect(donation.edonationSlaDueDate).not.toBeNull();
  expect(donation.notifications).toHaveLength(1);
  expect(existsSync(path.join(storageRoot, donation.slipFilePath))).toBe(true);
});

test("server rejects a slip whose contents are not an image", async ({ page }) => {
  await page.goto(`/?fund=${fundCode}`);
  await chooseStudent(page);
  await page.getByLabel("หรือระบุจำนวนเงินเอง").fill("250");
  await page.getByLabel("คำนำหน้า").fill("นาง");
  await page.locator("#donorName").fill("ผู้บริจาค ทดสอบ");
  await page.getByLabel("เลขประจำตัวผู้เสียภาษี").fill(taxIdWithCheckDigit("310050012345"));
  await page.getByLabel("เบอร์โทรศัพท์").fill("0812345678");
  await page.getByLabel("อีเมลสำหรับรับใบอนุโมทนาบัตร").fill("donor-e2e@example.test");
  await page.getByLabel("วันที่โอนเงิน").fill(bangkokToday());
  await page.getByLabel("เวลาที่โอนเงิน").fill("00:00");
  await page.locator("#slip").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not really a png file") });
  await page.getByLabel(/ข้าพเจ้ายินยอม/).check();
  await page.getByRole("button", { name: "ยืนยันการบริจาค" }).click();
  await confirmModal(page, "ยืนยันและส่งข้อมูล");
  await expect(page.locator("#slip-error")).toContainText("ไม่ใช่ภาพ JPG หรือ PNG");
  await expectToast(page, "กรุณาตรวจสอบข้อมูลที่ไฮไลต์ไว้");
  expect(await prisma.donation.count({ where: { fundId } })).toBe(0);
});

test("mobile layout has no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/?fund=${fundCode}`);
  await expect(page.getByRole("button", { name: "ยืนยันการบริจาค" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/donate-mobile.png", fullPage: true });
});
