import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { createDatabaseClient } from "../../lib/database";
import { confirmModal, expectToast } from "./ui";
import { hashPassword } from "../../lib/password";

const password = randomBytes(24).toString("hex");
const STUDENT = `นายทดสอบ อีทูอี${randomBytes(3).toString("hex")}`;
const IMPORT_TAG = randomBytes(3).toString("hex");
const PROGRAM = `หลักสูตรทดสอบ ${randomBytes(3).toString("hex")}`;
const IMPORTED = [`นางสาวนำเข้า หนึ่ง${IMPORT_TAG}`, `นายนำเข้า สอง${IMPORT_TAG}`];

let prisma: ReturnType<typeof createDatabaseClient>;
let userId: number;
let email: string;
let fundId: number;
let fundCode: string;
let savedSettings: Awaited<ReturnType<typeof prisma.certificateSetting.findUnique>> = null;
let savedPayment: Awaited<ReturnType<typeof prisma.paymentSetting.findUnique>> = null;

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
  email = `settings-test-${suffix}@example.test`;
  userId = (await prisma.adminUser.create({ data: { username: `settings-test-${suffix}`, email, fullName: "ผู้ตั้งค่าทดสอบ", passwordHash: await hashPassword(password), role: "ADMIN" } })).userId;
  fundCode = `E2E_SETTINGS_${suffix.toUpperCase()}`;
  fundId = (await prisma.scholarshipFund.create({ data: { fundCode, fundNameTh: "ทุนทดสอบการตั้งค่า", requiresStudentName: true, bankAccountNo: "ยังไม่ได้ตั้งค่า", isActive: false } })).fundId;
  savedSettings = await prisma.certificateSetting.findUnique({ where: { settingId: 1 } });
  savedPayment = await prisma.paymentSetting.findUnique({ where: { settingId: 1 } });
});

test.afterAll(async () => {
  await prisma.scholarshipStudent.deleteMany({ where: { fullName: { in: [STUDENT, ...IMPORTED] } } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
  // Put the certificate settings back the way they were.
  if (savedSettings) await prisma.certificateSetting.update({ where: { settingId: 1 }, data: { ...savedSettings, updatedBy: null } });
  else await prisma.certificateSetting.deleteMany({ where: { settingId: 1 } });
  // ...and the shared payment account, and any purpose the test created but did not delete.
  if (savedPayment) await prisma.paymentSetting.update({ where: { settingId: 1 }, data: savedPayment });
  else await prisma.paymentSetting.deleteMany({ where: { settingId: 1 } });
  await prisma.scholarshipFund.deleteMany({ where: { fundCode: { startsWith: "E2E_NEW_" }, donations: { none: {} } } });
  await prisma.auditLog.deleteMany({ where: { userId } });
  await prisma.adminSession.deleteMany({ where: { userId } });
  await prisma.adminUser.delete({ where: { userId } });
  await prisma.$disconnect();
});

test("fund settings open the fund with a PromptPay QR that carries the amount", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "กองทุนและการชำระเงิน" }).click();
  const form = page.locator("form", { has: page.getByRole("heading", { name: fundCode }) });
  await form.getByLabel("บัญชีแยกของวัตถุประสงค์นี้").check();
  await form.getByLabel("เปิดรับบริจาควัตถุประสงค์นี้").check();
  await form.getByRole("button", { name: "บันทึก" }).click();
  await expectToast(page, "ต้องกรอกเลขที่บัญชีจริง");

  await form.getByLabel("เลขที่บัญชี", { exact: true }).fill("512-0-12345-6");
  await form.getByLabel("ชื่อบัญชี", { exact: true }).fill("กองทุนทดสอบ อีทูอี");
  await form.getByLabel(/^QR พร้อมเพย์/).check();
  await form.getByLabel("พร้อมเพย์", { exact: true }).fill("0994000165552");
  await expect(form.getByRole("img", { name: /QR พร้อมเพย์/ })).toBeVisible();
  await form.getByRole("button", { name: "บันทึก" }).click();
  await expectToast(page, "บันทึกแล้ว กองทุนนี้เปิดรับบริจาค");
  const fund = await prisma.scholarshipFund.findUniqueOrThrow({ where: { fundId } });
  expect(fund).toMatchObject({ isActive: true, paymentMode: "OWN", qrType: "PROMPTPAY", bankAccountNo: "512-0-12345-6", promptpayId: "0994000165552", bankAccountName: "กองทุนทดสอบ อีทูอี" });
  await page.screenshot({ path: "test-results/settings-funds.png", fullPage: true });

  await page.goto(`/?fund=${fundCode}`);
  await page.getByRole("button", { name: "1,000 ฿" }).click();
  await expect(page.getByRole("img", { name: "QR พร้อมเพย์ ยอด 1000.00 บาท" })).toBeVisible();
  await expect(page.getByText("กองทุนทดสอบ อีทูอี")).toBeVisible();
  await page.screenshot({ path: "test-results/donate-qr.png", fullPage: true });

  // Donors can save the QR as an image to open later in their banking app.
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "บันทึก QR Code" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`QR-บริจาค-${fundCode}-1000.00.png`);
  await download.saveAs("test-results/donate-qr-download.png");
  const png = await readFile("test-results/donate-qr-download.png");
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(1440); // 720px drawn at 2x
  await expectToast(page, "บันทึก QR Code แล้ว");
});

test("new purpose on the shared account shows the shared bank-account QR, and can be deleted", async ({ page }) => {
  const newCode = `E2E_NEW_${randomBytes(4).toString("hex").toUpperCase()}`;
  const newName = `ทุนทดสอบใหม่ ${newCode}`;
  await signIn(page);
  await page.goto("/admin/settings");

  // Shared account with a QR built from the bank account number.
  const shared = page.locator("form", { has: page.getByRole("heading", { name: "บัญชีรับเงินรวม" }) });
  await shared.getByLabel("ธนาคาร", { exact: true }).selectOption("006");
  await shared.getByLabel("เลขที่บัญชี", { exact: true }).fill("512-0-12345-6");
  await shared.getByLabel(/^QR จากเลขบัญชีธนาคาร/).check();
  await expect(shared.getByRole("img", { name: "QR เลขบัญชีธนาคาร" })).toBeVisible();
  await shared.getByRole("button", { name: "บันทึกบัญชีรับเงินรวม" }).click();
  await expectToast(page, "บันทึกบัญชีรับเงินรวมแล้ว");

  // Create a purpose; it starts closed and on the shared account.
  await page.getByLabel("ชื่อวัตถุประสงค์", { exact: true }).fill(newName);
  await page.getByLabel("รหัส (ไม่บังคับ)").fill(newCode);
  await page.getByRole("button", { name: "+ เพิ่ม" }).click();
  const card = page.locator("form", { has: page.getByRole("heading", { name: newCode }) });
  await expect(card).toBeVisible();
  await expect(card.getByLabel("ใช้บัญชีรับเงินรวม")).toBeChecked();
  await card.getByLabel("เปิดรับบริจาควัตถุประสงค์นี้").check();
  await card.getByRole("button", { name: "บันทึก" }).click();
  await expectToast(page, "บันทึกแล้ว กองทุนนี้เปิดรับบริจาค");
  await page.screenshot({ path: "test-results/settings-shared.png", fullPage: true });

  await page.goto(`/?fund=${newCode}`);
  await page.getByRole("button", { name: "500 ฿" }).click();
  await expect(page.getByRole("img", { name: "QR เลขบัญชีธนาคาร ยอด 500.00 บาท" })).toBeVisible();
  await expect(page.getByText("512-0-12345-6")).toBeVisible();

  // A purpose with no donations can be deleted.
  await page.goto("/admin/settings");
  await page.locator(".admin-settings-card", { has: page.getByRole("heading", { name: newCode }) }).getByRole("button", { name: "ลบวัตถุประสงค์นี้" }).click();
  await confirmModal(page, "ลบ");
  await expectToast(page, "ลบวัตถุประสงค์แล้ว");
  await expect(page.getByRole("heading", { name: newCode })).toHaveCount(0);
  expect(await prisma.scholarshipFund.count({ where: { fundCode: newCode } })).toBe(0);
});

test("students added in settings become the donor's recipient choices", async ({ page }) => {
  await prisma.scholarshipFund.update({ where: { fundId }, data: { isActive: true, bankAccountNo: "512-0-12345-6" } });
  await signIn(page);
  await page.goto("/admin/settings/students");
  // New order: รหัสนิสิต, ชื่อ–นามสกุล, ชั้นปี, หลักสูตร
  await page.getByLabel(/หนึ่งบรรทัดต่อหนึ่งคน/).fill(`E2E001, ${STUDENT}, 3, ${PROGRAM}`);
  await page.getByRole("button", { name: "เพิ่มรายชื่อ" }).click();
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: STUDENT, exact: true }) });
  await expect(row.getByRole("cell")).toHaveText(["E2E001", STUDENT, "3", PROGRAM, "แสดงบนฟอร์ม", /แก้ไข/]);
  expect(await prisma.scholarshipStudent.findFirstOrThrow({ where: { fullName: STUDENT } })).toMatchObject({ studentCode: "E2E001", yearLevel: 3, program: PROGRAM });

  // The program tab shows only that program.
  await page.getByRole("navigation", { name: "แยกตามหลักสูตร" }).getByRole("link", { name: new RegExp(PROGRAM) }).click();
  await expect(page).toHaveURL(/program=/);
  await expect(page.locator(".st-table tbody tr")).toHaveCount(1);

  // Export follows the tab: one student, headers the import understands.
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: /^ส่งออก Excel/ }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toMatch(/^รายชื่อนิสิตผู้รับทุน-.+-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await readFile(await exported.path()) as unknown as ArrayBuffer);
  const exportSheet = book.worksheets[0];
  expect((exportSheet.getRow(1).values as unknown[]).slice(1, 5)).toEqual(["รหัสนิสิต", "ชื่อ–นามสกุล", "ชั้นปี", "หลักสูตร"]);
  expect(exportSheet.actualRowCount).toBe(2);
  expect((exportSheet.getRow(2).values as unknown[]).slice(1, 6)).toEqual(["E2E001", STUDENT, 3, PROGRAM, "แสดง"]);

  // Edit: year and program.
  await row.getByRole("button", { name: `แก้ไข ${STUDENT}` }).click();
  const edit = page.getByRole("dialog", { name: `แก้ไขข้อมูล ${STUDENT}` });
  await edit.getByLabel("ชั้นปี").selectOption("4");
  await edit.getByLabel("หลักสูตร").fill(`${PROGRAM} (แก้)`);
  await edit.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expectToast(page, `บันทึกข้อมูล ${STUDENT} แล้ว`);
  await expect(edit).toBeHidden();
  expect(await prisma.scholarshipStudent.findFirstOrThrow({ where: { fullName: STUDENT } })).toMatchObject({ yearLevel: 4, program: `${PROGRAM} (แก้)` });
  await page.goto("/admin/settings/students");
  await expect(row.getByRole("cell").nth(3)).toHaveText(`${PROGRAM} (แก้)`);
  await page.screenshot({ path: "test-results/students-list.png" });

  // Donors find the student by code and see the details.
  await page.goto(`/?fund=${fundCode}`);
  const picker = page.getByRole("combobox", { name: "เลือกนิสิตผู้รับทุน" });
  await picker.fill("E2E001");
  const option = page.getByRole("option", { name: new RegExp(STUDENT) });
  await expect(option).toHaveCount(1);
  await expect(option).toContainText(`รหัส E2E001 · ชั้นปีที่ 4 · ${PROGRAM} (แก้)`);
  await expect(page.locator(".sp-group", { hasText: `${PROGRAM} (แก้)` })).toBeVisible();
  await picker.fill(""); // the whole list, grouped by program
  await page.setViewportSize({ width: 1280, height: 1100 });
  await picker.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/donate-student-picker.png" });
  await picker.fill("E2E001");
  await option.click();
  await expect(page.locator(".sp-selected")).toContainText(`เลือก ${STUDENT} · รหัส E2E001 · ชั้นปีที่ 4`);
});

test("certificate settings change the generated PDF", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/settings/certificate");
  await page.getByLabel("ชื่อผู้ลงนาม").fill("ผู้ทดสอบ ลงนามอีทูอี");
  await page.getByRole("radio", { name: /ส่งอัตโนมัติ/ }).check();
  await page.screenshot({ path: "test-results/admin-email-setting.png", fullPage: true });
  await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expectToast(page, "บันทึกการตั้งค่าแล้ว");
  expect(await prisma.certificateSetting.findUniqueOrThrow({ where: { settingId: 1 } })).toMatchObject({ signerName: "ผู้ทดสอบ ลงนามอีทูอี", emailAutoSend: true });
  await page.reload();
  await expect(page.getByRole("radio", { name: /ส่งอัตโนมัติ/ })).toBeChecked();
  await page.getByRole("radio", { name: /ส่งเอง/ }).check();
  await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect.poll(async () => (await prisma.certificateSetting.findUniqueOrThrow({ where: { settingId: 1 } })).emailAutoSend).toBe(false);

  const preview = await page.request.get("/admin/settings/certificate/preview");
  expect(preview.status()).toBe(200);
  const bytes = await preview.body();
  expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
  await writeFile("test-results/certificate-preview.pdf", bytes);
});

test("settings routes and files require an admin session", async ({ request }) => {
  for (const url of ["/admin/settings/certificate/preview", "/admin/settings/certificate/background", "/admin/settings/signature", "/admin/settings/students/export"]) {
    expect((await request.get(url)).status()).toBe(401);
  }
});

test("students can be imported from an Excel file after a preview", async ({ page }) => {
  // Registrar-style file: prefix / first name / last name in separate columns.
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("รายชื่อ");
  sheet.addRow(["รหัสนิสิต", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชั้นปี", "หลักสูตร"]);
  sheet.addRow(["66000001", "นางสาว", "นำเข้า", `หนึ่ง${IMPORT_TAG}`, 2, "แพทยศาสตรบัณฑิต"]);
  sheet.addRow(["", "นาย", "นำเข้า", `สอง${IMPORT_TAG}`, "", ""]);
  sheet.addRow(["", "นาย", "นำเข้า", `สอง${IMPORT_TAG}`, "", ""]); // repeated in the file
  sheet.addRow(["66000009", "นาย", "ปีผิด", IMPORT_TAG, 9, ""]); // invalid year
  const file = Buffer.from(await workbook.xlsx.writeBuffer());

  // Pick the file the way staff do: through the button (it only works once the page is interactive).
  const chooseImportFile = async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "เลือกไฟล์", exact: true }).click();
    await (await chooser).setFiles({ name: "students.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: file });
  };

  await signIn(page);
  await page.goto("/admin/settings/students");
  const template = await page.request.get("/admin/settings/students/template");
  expect(template.status()).toBe(200);
  expect(template.headers()["content-type"]).toContain("spreadsheetml");
  await page.screenshot({ path: "test-results/students-import-panel.png" });

  await chooseImportFile();
  const dialog = page.getByRole("dialog", { name: /ตรวจสอบก่อนนำเข้า/ });
  await expect(dialog.getByText("จะเพิ่ม 2")).toBeVisible();
  await expect(dialog.getByText("ข้าม (มีอยู่แล้ว/ซ้ำ) 1")).toBeVisible();
  await expect(dialog.getByText("ข้อมูลไม่ถูกต้อง 1")).toBeVisible();
  await expect(dialog.getByRole("cell", { name: IMPORTED[0], exact: true })).toBeVisible(); // prefix joined without a space
  await expect(dialog).toContainText("ชั้นปีต้องเป็น 1–6");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/students-import-preview.png" });
  expect(await prisma.scholarshipStudent.count({ where: { fullName: { in: IMPORTED } } })).toBe(0); // preview saves nothing

  await dialog.getByRole("button", { name: "นำเข้า 2 รายชื่อ" }).click();
  await expectToast(page, /นำเข้า 2 รายชื่อจาก students.xlsx/);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("cell", { name: IMPORTED[1], exact: true })).toBeVisible();
  const saved = await prisma.scholarshipStudent.findFirstOrThrow({ where: { fullName: IMPORTED[0] } });
  expect(saved).toMatchObject({ studentCode: "66000001", yearLevel: 2, program: "แพทยศาสตรบัณฑิต" });

  // Importing the same file again adds nothing.
  await chooseImportFile();
  await expect(dialog.getByText("จะเพิ่ม 0")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "นำเข้า 0 รายชื่อ" })).toBeDisabled();
});
