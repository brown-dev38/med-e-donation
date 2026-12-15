import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../../lib/database";
import { encryptTaxId, hashTaxId, maskTaxId } from "../../lib/donor-crypto";
import { hashPassword } from "../../lib/password";
import { expectToast } from "./ui";

const storageRoot = path.resolve(process.env.SLIP_STORAGE_DIR?.trim() || "storage");
const password = randomBytes(24).toString("hex");
const suffix = randomBytes(6).toString("hex");
const email = `design-test-${suffix}@example.test`;
let prisma: ReturnType<typeof createDatabaseClient>;
let userId: number;
let fundId: number;
const FUND = `ทุนทดสอบสรุปปี ${suffix}`;

/** A soft two-colour gradient PNG, like a certificate background. */
function gradientPng(width: number, height: number) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * (width * 3 + 1) + 1 + x * 3, t = (x / width + y / height) / 2;
    raw[at] = 236 - 60 * t; raw[at + 1] = 226 - 40 * t; raw[at + 2] = 246 - 10 * t;
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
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
  userId = (await prisma.adminUser.create({ data: { username: `design-test-${suffix}`, email, fullName: "ผู้ทดสอบออกแบบ", passwordHash: await hashPassword(password), role: "ADMIN" } })).userId;
  fundId = (await prisma.scholarshipFund.create({ data: { fundCode: `E2E_YEAR_${suffix.toUpperCase()}`, fundNameTh: FUND, bankAccountNo: "999-9-99999-9", isActive: false } })).fundId;
});

test.afterAll(async () => {
  await prisma.donation.deleteMany({ where: { fundId } });
  await prisma.scholarshipFund.delete({ where: { fundId } });
  await prisma.auditLog.deleteMany({ where: { userId } });
  await prisma.adminSession.deleteMany({ where: { userId } });
  await prisma.adminUser.delete({ where: { userId } });
  await prisma.$disconnect();
});

test("an admin designs the certificate: colours, frame and a background image, with a live preview", async ({ page }) => {
  const before = await prisma.certificateSetting.findUnique({ where: { settingId: 1 } });
  // A saved image would be deleted when replaced; skip rather than touch the real one.
  test.skip(!!before?.backgroundImagePath, "a real background image is configured");
  try {
    await signIn(page);
    await page.goto("/admin/settings/certificate");
    await page.getByRole("link", { name: /ออกแบบใบอนุโมทนาบัตร/ }).click();
    await expect(page.getByRole("heading", { name: "ออกแบบใบอนุโมทนาบัตร", level: 1 })).toBeVisible();
    const sheet = page.getByRole("img", { name: "ตัวอย่างใบอนุโมทนาบัตร" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: "test-results/design-default.png" });

    await page.getByRole("button", { name: "ม่วงพะเยา" }).click();
    await expect(sheet).toHaveCSS("background-color", "rgb(253, 251, 255)");
    await page.getByLabel(/^สีพื้น/).fill("#5a2a82");
    await expect(page.getByText(/ใกล้เคียงกับสีพื้นเกินไป/)).toBeVisible();
    await page.getByRole("button", { name: "ม่วงพะเยา" }).click();

    await page.getByLabel(/PNG หรือ JPG แนวนอน/).setInputFiles({ name: "bg.png", mimeType: "image/png", buffer: gradientPng(1684, 1190) });
    await expect(sheet.locator(".cd-sheet-bg")).toBeVisible();
    await page.getByLabel(/ความเข้มของภาพ/).fill("60");
    await page.getByRole("radio", { name: "กรอบเดี่ยว" }).check();
    await page.screenshot({ path: "test-results/design-purple.png" });

    // The real PDF of the unsaved design opens in a new tab.
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "เปิดเป็น PDF" }).click()]);
    await popup.waitForURL(/certificate\/preview/);
    await popup.close();
    expect((await prisma.certificateSetting.findUnique({ where: { settingId: 1 } }))?.primaryColor ?? "#204d3c").toBe(before?.primaryColor ?? "#204d3c");

    await page.getByRole("button", { name: "บันทึกแบบ" }).click();
    await expectToast(page, "บันทึกแบบแล้ว");
    const saved = await prisma.certificateSetting.findUniqueOrThrow({ where: { settingId: 1 } });
    expect(saved).toMatchObject({ primaryColor: "#5a2a82", frameStyle: "single", backgroundOpacity: 60, showLogo: true });
    expect(saved.orgName).toBe(before?.orgName ?? saved.orgName); // the texts are untouched
    expect(existsSync(path.join(storageRoot, saved.backgroundImagePath!))).toBe(true);
    const pdf = await page.request.get("/admin/settings/certificate/preview");
    expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
    expect((await pdf.body()).toString("latin1").match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1); // the background stays behind the text on one page
    await writeFile("test-results/certificate-design.pdf", await pdf.body());

    // A file that only looks like a PNG is refused and the saved design stays.
    const broken = { name: "broken.png", mimeType: "image/png", buffer: Buffer.concat([gradientPng(20, 14).subarray(0, 60), randomBytes(40)]) };
    const refused = await page.request.post("/admin/settings/certificate/preview", { multipart: { primaryColor: "#5a2a82", accentColor: "#c29a3f", textColor: "#33263f", paperColor: "#fdfbff", frameStyle: "single", showLogo: "on", backgroundOpacity: "60", background: broken } });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain("เปิดภาพนี้ไม่ได้");

    await page.reload();
    await expect(sheet.locator(".cd-sheet-bg")).toBeVisible();
    await page.getByRole("button", { name: "ลบภาพพื้นหลัง" }).click();
    await expect(sheet.locator(".cd-sheet-bg")).toHaveCount(0);
    await page.getByRole("button", { name: "บันทึกแบบ" }).click();
    await expect.poll(async () => (await prisma.certificateSetting.findUniqueOrThrow({ where: { settingId: 1 } })).backgroundImagePath).toBeNull();
    await expect.poll(() => existsSync(path.join(storageRoot, saved.backgroundImagePath!))).toBe(false);
  } finally {
    if (before) await prisma.certificateSetting.update({ where: { settingId: 1 }, data: before });
    else await prisma.certificateSetting.deleteMany({ where: { settingId: 1 } });
  }
});

test("the dashboard sums up a year by fiscal or calendar year", async ({ page }) => {
  const taxId = "3560100294812";
  const rows = [["2015-10-05", "1000.00"], ["2016-02-10", "2500.00"], ["2016-11-01", "700.00"]];
  for (const [index, [date, amount]] of rows.entries()) {
    await prisma.donation.create({ data: {
      referenceNo: `E2E-YR-${randomBytes(4).toString("hex")}`, fundId, donorType: "INDIVIDUAL", donorPrefix: "นาย", donorName: `ทดสอบปี ${index}`,
      taxIdEncrypted: encryptTaxId(taxId), taxIdMasked: maskTaxId(taxId), taxIdHash: hashTaxId(taxId), phone: "0812345678", email: null, amount,
      transferDate: new Date(`${date}T00:00:00Z`), transferTime: new Date("1970-01-01T10:00:00Z"), slipFilePath: "slips/e2e/none.png", verificationStatus: "COMPLETED_RD",
    } });
  }
  await signIn(page);
  await page.screenshot({ path: "test-results/dashboard-year.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/dashboard-year-mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/admin?year=2559");
  const section = page.getByRole("region", { name: "สรุปปีงบประมาณ 2559" });
  await expect(section).toContainText("1 ต.ค. 2558 – 30 ก.ย. 2559");
  await expect(section.locator(".yr-tiles")).toContainText("3,500.00 บาท");
  await expect(section.locator(".yr-tiles")).toContainText("1 ราย"); // same donor twice
  await expect(section.getByRole("listitem", { name: "ก.พ. 2559: 2,500.00 บาท 1 รายการ" })).toBeVisible();
  await expect(section.getByRole("cell", { name: FUND })).toBeVisible();
  await section.getByRole("link", { name: "ปีปฏิทิน" }).click();
  await expect(page.getByRole("region", { name: /^สรุปปีปฏิทิน/ })).toBeVisible();
  await page.goto("/admin?year=2559&by=calendar");
  const calendar = page.getByRole("region", { name: "สรุปปีปฏิทิน 2559" });
  await expect(calendar.locator(".yr-tiles")).toContainText("3,200.00 บาท");
  await expect(calendar.locator(".yr-tiles")).toContainText("เพิ่มขึ้น 220% จากปีก่อน");
  await calendar.getByRole("listitem", { name: /^ก\.พ\./ }).hover();
  await page.screenshot({ path: "test-results/dashboard-year-hover.png" });
});
