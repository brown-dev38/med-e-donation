import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { confirmModal, expectToast } from "./ui";
import { encryptTaxId, hashTaxId, maskTaxId } from "../../lib/donor-crypto";
import { hashPassword } from "../../lib/password";

const password = randomBytes(24).toString("hex");
const TAG = `ทดสอบส่งออก${randomBytes(3).toString("hex")}`; // unique name part, used to search the list
let prisma: ReturnType<typeof createDatabaseClient>;
let userId: number;
let email: string;
let fundId: number;
const donationIds: string[] = [];

function taxIdWithCheckDigit(first12: string) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (13 - i);
  return `${first12}${(11 - (sum % 11)) % 10}`;
}
// Leading zero on purpose: Excel must keep it as text.
const TAX_ID = taxIdWithCheckDigit("010555012345");

async function addDonation(name: string, taxId: string, status: "WAITING_TREASURY_RD" | "PENDING_SLIP_CHECK" = "WAITING_TREASURY_RD", needTaxDeduction = true) {
  const donation = await prisma.donation.create({
    data: {
      referenceNo: `E2E-EXP-${randomBytes(4).toString("hex")}`, fundId, donorType: "CORPORATE", donorPrefix: "บริษัท", donorName: `${name} ${TAG}`,
      taxIdEncrypted: encryptTaxId(taxId), taxIdMasked: maskTaxId(taxId), taxIdHash: hashTaxId(taxId),
      phone: "0812345678", email: "export-e2e@example.test", amount: "2500.50", needTaxDeduction,
      transferDate: new Date("2026-11-20T00:00:00Z"), transferTime: new Date("1970-01-01T09:30:00Z"),
      slipFilePath: "slips/e2e/none.png", verificationStatus: status,
    },
  });
  donationIds.push(donation.donationId);
  return donation;
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("อีเมลผู้ดูแลระบบ").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
}

test.beforeAll(async () => {
  prisma = createDatabaseClient();
  const suffix = randomBytes(6).toString("hex");
  email = `export-test-${suffix}@example.test`;
  userId = (await prisma.adminUser.create({ data: { username: `export-test-${suffix}`, email, fullName: "ผู้ทดสอบส่งออก", passwordHash: await hashPassword(password), role: "EMPLOYEE" } })).userId;
  fundId = (await prisma.scholarshipFund.create({ data: { fundCode: `E2E_EXPORT_${suffix.toUpperCase()}`, fundNameTh: "ทุนทดสอบการส่งออก", bankAccountNo: "999-9-99999-9", isActive: false } })).fundId;
});

test.afterAll(async () => {
  const items = await prisma.edonationExportItem.findMany({ where: { donationId: { in: donationIds } }, select: { batchId: true } });
  await prisma.edonationExportBatch.deleteMany({ where: { batchId: { in: [...new Set(items.map((item) => item.batchId))] } } }); // items cascade
  await prisma.donation.deleteMany({ where: { donationId: { in: donationIds } } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
  await prisma.auditLog.deleteMany({ where: { userId } });
  await prisma.adminSession.deleteMany({ where: { userId } });
  await prisma.adminUser.delete({ where: { userId } });
  await prisma.$disconnect();
});

test("finance export from the donation list: tick one or many, Excel or PDF, exported vs not exported", async ({ page, request }) => {
  const company = await addDonation("หนึ่ง", TAX_ID);
  const second = await addDonation("สอง", taxIdWithCheckDigit("110170023070"), "WAITING_TREASURY_RD", false);
  const third = await addDonation("สาม", taxIdWithCheckDigit("356010029481"));
  await addDonation("ยังไม่ตรวจสลิป", taxIdWithCheckDigit("310050012345"), "PENDING_SLIP_CHECK");
  await signIn(page);

  // The separate export page and its menu are gone.
  const sidebar = page.getByRole("complementary", { name: "เมนูผู้ดูแล" });
  await expect(sidebar.getByRole("link", { name: /ส่งออก Excel/ })).toHaveCount(0);
  await page.goto(`/admin/donations?status=WAITING_TREASURY_RD&q=${encodeURIComponent(TAG)}`);
  const exportFilter = page.getByRole("navigation", { name: "กรองตามการส่งออก" });
  await expect(exportFilter.getByRole("link", { name: "ยังไม่ส่งออก (3)" })).toBeVisible();
  await expect(exportFilter.getByRole("link", { name: "ส่งออกแล้ว (0)" })).toBeVisible();

  // Tick two donors and export them as Excel.
  const bar = page.getByRole("region", { name: "ส่งออกให้กองคลัง" });
  await expect(bar.getByRole("button", { name: "ส่งออก Excel" })).toBeDisabled();
  await page.getByRole("checkbox", { name: `เลือก บริษัท หนึ่ง ${TAG} ${company.referenceNo}` }).check();
  await page.getByRole("checkbox", { name: `เลือก บริษัท สอง ${TAG} ${second.referenceNo}` }).check();
  await expect(bar).toContainText("เลือก 2 รายการ");
  await page.screenshot({ path: "test-results/admin-export-select.png", fullPage: true });
  const excelDownload = page.waitForEvent("download");
  await bar.getByRole("button", { name: "ส่งออก Excel" }).click();
  await confirmModal(page, "ส่งออก Excel");
  const excel = await excelDownload;
  expect(excel.suggestedFilename()).toMatch(/^e-donation-EXP-\d{6}-\d{2,}\.xlsx$/);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await excel.path());
  const sheet = workbook.getWorksheet("e-Donation")!;
  const header = (sheet.getRow(4).values as ExcelJS.CellValue[]).slice(1);
  const col = (title: string) => header.indexOf(title) + 1;
  const rows = [5, 6].map((index) => sheet.getRow(index));
  const byName = (name: string) => rows.find((row) => String(row.getCell(col("ชื่อ–นามสกุล / ชื่อนิติบุคคล")).value).startsWith(name))!;
  expect(byName("หนึ่ง").getCell(col("เลขประจำตัวผู้เสียภาษี 13 หลัก")).value).toBe(TAX_ID); // full, with its leading zero
  expect(byName("สอง").getCell(col("ประสงค์ลดหย่อนภาษี")).value).toBe("ไม่ต้องการ");
  expect(sheet.getRow(7).getCell(col("จำนวนเงินบริจาค (บาท)")).value).toBe(5001);

  // The table now tells exported and not-exported rows apart, and filters by it.
  await expect(exportFilter.getByRole("link", { name: "ส่งออกแล้ว (2)" })).toBeVisible();
  const batch = (await prisma.edonationExportItem.findFirstOrThrow({ where: { donationId: company.donationId }, include: { batch: true } })).batch;
  await expect(page.getByRole("row", { name: new RegExp(company.referenceNo) })).toContainText(`ส่งออกแล้ว${batch.batchNo}`);
  await exportFilter.getByRole("link", { name: "ยังไม่ส่งออก (1)" }).click();
  await expect(page).toHaveURL(/export=pending/);
  await expect(page.getByRole("row", { name: new RegExp(third.referenceNo) })).toContainText("ยังไม่ส่งออก");
  await expect(page.getByRole("row", { name: new RegExp(company.referenceNo) })).toHaveCount(0);

  // One donor as PDF, using "select the not-exported ones".
  await bar.getByRole("button", { name: "เลือกที่ยังไม่ส่งออก (1)" }).click();
  const pdfDownload = page.waitForEvent("download");
  await bar.getByRole("button", { name: "ส่งออก PDF" }).click();
  await confirmModal(page, "ส่งออก PDF");
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toMatch(/^e-donation-EXP-\d{6}-\d{2,}\.pdf$/);
  const pdfBytes = await readFile(await pdf.path());
  expect(pdfBytes.subarray(0, 4).toString()).toBe("%PDF");
  await writeFile("test-results/export-e2e.pdf", pdfBytes);
  await expect(page.getByText("ไม่มีรายการที่ยังไม่ส่งออก")).toBeVisible();
  const statuses = await prisma.donation.findMany({ where: { donationId: { in: donationIds } }, select: { verificationStatus: true, edonationExportStatus: true } });
  expect(statuses.filter((row) => row.edonationExportStatus === "EXPORTED")).toHaveLength(3);
  expect(statuses.find((row) => row.verificationStatus === "PENDING_SLIP_CHECK")!.edonationExportStatus).toBe("PENDING");
  const actions = (await prisma.auditLog.findMany({ where: { userId, action: { contains: "EDONATION" } } })).map((log) => log.action).sort();
  expect(actions).toEqual(["DOWNLOAD_EXCEL_EDONATION", "DOWNLOAD_PDF_EDONATION", "EXPORT_EXCEL_EDONATION", "EXPORT_EXCEL_EDONATION"]);

  // A donation encrypted with an earlier key no longer breaks the file: it is flagged with the masked number.
  await prisma.donation.update({ where: { donationId: second.donationId }, data: { taxIdEncrypted: ["v1", ...[12, 16, 13].map((size) => randomBytes(size).toString("base64url"))].join(":") } });
  for (const [label, magic] of [["Excel", "PK"], ["PDF", "%PDF"]]) {
    await page.goto(`/admin/donations?status=WAITING_TREASURY_RD&q=${encodeURIComponent(TAG)}`);
    await page.getByRole("checkbox", { name: `เลือก บริษัท หนึ่ง ${TAG} ${company.referenceNo}` }).check();
    await page.getByRole("checkbox", { name: `เลือก บริษัท สอง ${TAG} ${second.referenceNo}` }).check();
    const oldKeyDownload = page.waitForEvent("download");
    await bar.getByRole("button", { name: `ส่งออก ${label}` }).click();
    await confirmModal(page, `ส่งออก ${label}`);
    const file = await (await oldKeyDownload).path();
    expect((await readFile(file)).subarray(0, magic.length).toString()).toBe(magic);
    await expectToast(page, "มี 1 รายการที่อ่านเลขผู้เสียภาษีเต็มไม่ได้");
    if (label === "PDF") { await writeFile("test-results/export-unreadable.pdf", await readFile(file)); continue; }
    const flagged = new ExcelJS.Workbook();
    await flagged.xlsx.readFile(file);
    const flaggedSheet = flagged.getWorksheet("e-Donation")!;
    expect(String(flaggedSheet.getCell(3, 1).value)).toContain("มี 1 รายการ");
    expect([5, 6].map((index) => flaggedSheet.getRow(index).getCell(2).value).sort()).toEqual([TAX_ID, maskTaxId(taxIdWithCheckDigit("110170023070"))].sort());
  }
  // If the file cannot be built at all, staff see an error and nothing is saved.
  await page.route("**/admin/exports/*/download*", (route) => route.fulfill({ status: 500, body: "Could not build the file" }));
  await page.getByRole("checkbox", { name: `เลือก บริษัท หนึ่ง ${TAG} ${company.referenceNo}` }).check(); // the selection clears after an export
  await bar.getByRole("button", { name: "ส่งออก Excel" }).click();
  await confirmModal(page, "ส่งออก Excel");
  await expectToast(page, /สร้างไฟล์ไม่สำเร็จ/);
  await page.unroute("**/admin/exports/*/download*");
  await page.goto(`/admin/donations?status=WAITING_TREASURY_RD&export=pending&q=${encodeURIComponent(TAG)}`);

  // Leaving and coming back must not download anything again.
  let extraDownloads = 0;
  page.on("download", () => { extraDownloads += 1; });
  await sidebar.getByRole("link", { name: "ภาพรวม" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goBack();
  await expect(page).toHaveURL(/export=pending/);
  await page.waitForTimeout(2_000);
  expect(extraDownloads).toBe(0);

  // Files hold full tax IDs: staff session required.
  expect((await request.get(`/admin/exports/${batch.batchId}/download?format=pdf`)).status()).toBe(401);
});
