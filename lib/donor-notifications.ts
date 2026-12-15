import "server-only";
import { renderCertificatePdf } from "./certificate-pdf";
import { getCertificateSettings } from "./certificate-settings";
import { sendMail } from "./mailer";
import { prisma } from "./prisma";
import { readPrivateFile, savePrivateFile } from "./slip-storage";
import { bahtText, fillTemplate, formatAmount, thaiLongDate, type TemplateValues } from "./thai-text";

const donationInclude = { fund: { select: { fundNameTh: true } }, certificate: true } as const;

async function loadDonation(donationId: string) {
  return prisma.donation.findUniqueOrThrow({ where: { donationId }, include: donationInclude });
}

type LoadedDonation = Awaited<ReturnType<typeof loadDonation>>;

function templateValues(donation: LoadedDonation): TemplateValues {
  return {
    donor_name: `${donation.donorPrefix} ${donation.donorName}`.trim(),
    amount: formatAmount(donation.amount),
    amount_text: bahtText(donation.amount.toString()),
    fund_name: donation.fund.fundNameTh,
    reference_no: donation.referenceNo,
    document_no: donation.certificate?.documentNo ?? "-",
    transfer_date: thaiLongDate(donation.transferDate, "utcDate"),
  };
}

const pdfFileName = (documentNo: string) => `${documentNo.replace(/[^A-Za-z0-9-]/g, "-")}.pdf`;

/** Renders the certificate with the current settings and stores it under storage/certificates/. */
export async function generateCertificatePdf(donationId: string) {
  const donation = await loadDonation(donationId);
  const certificate = donation.certificate;
  if (!certificate) throw new Error("Certificate has not been issued.");
  const settings = await getCertificateSettings();
  const pdf = await renderCertificatePdf(
    {
      documentNo: certificate.documentNo,
      referenceNo: donation.referenceNo,
      donorName: `${donation.donorPrefix} ${donation.donorName}`.trim(),
      amount: donation.amount.toString(),
      fundName: donation.fund.fundNameTh,
      studentName: donation.studentRecipientName,
      issuedAt: certificate.issuedAt,
      transferDate: donation.transferDate,
    },
    settings,
  );
  const relative = `certificates/${certificate.fiscalYearBe}/${pdfFileName(certificate.documentNo)}`;
  await savePrivateFile(relative, pdf, { overwrite: true });
  await prisma.acknowledgementCertificate.update({ where: { certificateId: certificate.certificateId }, data: { pdfFilePath: relative } });
  return { pdf, fileName: pdfFileName(certificate.documentNo) };
}

export async function getCertificatePdf(donationId: string) {
  const donation = await loadDonation(donationId);
  const certificate = donation.certificate;
  if (!certificate) return null;
  if (certificate.pdfFilePath) {
    const stored = await readPrivateFile(certificate.pdfFilePath).catch(() => null);
    if (stored) return { pdf: stored, fileName: pdfFileName(certificate.documentNo) };
  }
  return generateCertificatePdf(donationId);
}

export type EmailResult = { ok: true; delivery: "smtp" | "outbox" } | { ok: false; error: string };

export const NO_EMAIL = "ผู้บริจาคไม่ได้ระบุอีเมล ให้ดาวน์โหลด PDF แล้วส่งให้ผู้บริจาคทางช่องทางอื่น";

/** Email 1 (sent from the pop-up after the payment is confirmed): the certificate PDF. Records SENT or FAILED. */
export async function sendCertificateEmail(donationId: string): Promise<EmailResult> {
  const donation = await loadDonation(donationId);
  if (!donation.certificate) return { ok: false, error: "ยังไม่ได้ออกใบอนุโมทนาบัตร" };
  if (!donation.email) return { ok: false, error: NO_EMAIL };
  try {
    const [settings, file] = await Promise.all([getCertificateSettings(), getCertificatePdf(donationId)]);
    const values = templateValues(donation);
    const result = await sendMail({
      to: donation.email,
      subject: fillTemplate(settings.certificateEmailSubject, values),
      text: fillTemplate(settings.certificateEmailBody, values),
      attachments: file ? [{ filename: file.fileName, content: file.pdf, contentType: "application/pdf" }] : [],
    });
    await prisma.acknowledgementCertificate.update({ where: { certificateId: donation.certificate.certificateId }, data: { emailSentStatus: "SENT", emailSentAt: new Date() } });
    return { ok: true, delivery: result.delivery };
  } catch (error) {
    console.error("Certificate email failed", error instanceof Error ? error.message : "unknown error");
    await prisma.acknowledgementCertificate.update({ where: { certificateId: donation.certificate.certificateId }, data: { emailSentStatus: "FAILED" } });
    return { ok: false, error: "ส่งอีเมลไม่สำเร็จ" };
  }
}

/** Email 2 (sent from the pop-up after the RD submission is confirmed): the donation is in the RD e-Donation system. */
export async function sendRdConfirmationEmail(donationId: string): Promise<EmailResult> {
  const donation = await loadDonation(donationId);
  if (!donation.email) return { ok: false, error: NO_EMAIL };
  try {
    const settings = await getCertificateSettings();
    const values = templateValues(donation);
    const result = await sendMail({ to: donation.email, subject: fillTemplate(settings.rdEmailSubject, values), text: fillTemplate(settings.rdEmailBody, values) });
    await prisma.donation.update({ where: { donationId }, data: { rdConfirmEmailSentAt: new Date() } });
    return { ok: true, delivery: result.delivery };
  } catch (error) {
    console.error("e-Donation confirmation email failed", error instanceof Error ? error.message : "unknown error");
    return { ok: false, error: "ส่งอีเมลไม่สำเร็จ" };
  }
}

export type EmailDraft = {
  to: string;
  subject: string;
  body: string;
  attachmentName: string | null;
  /** The admin chose automatic sending in the settings. */
  autoEnabled: boolean;
  /** When this email was last recorded as sent, and how ("unknown" when the audit log has no entry). */
  lastSent: { at: string; by: "auto" | "manual" | "unknown" } | null;
};

async function lastSent(donation: LoadedDonation, kind: "certificate" | "rd"): Promise<EmailDraft["lastSent"]> {
  const at = kind === "certificate" ? (donation.certificate?.emailSentStatus === "SENT" ? donation.certificate.emailSentAt : null) : donation.rdConfirmEmailSentAt;
  if (!at) return null;
  const action = kind === "certificate" ? "SEND_CERTIFICATE_EMAIL" : "SEND_RD_EMAIL";
  const logs = await prisma.auditLog.findMany({
    where: { targetTable: "donations", targetId: donation.donationId, action: { in: [action, `${action}_MANUAL`] } },
    orderBy: { logId: "desc" },
    take: 10,
    select: { action: true, details: true },
  });
  const log = logs.find((entry) => entry.action !== action || (entry.details as { ok?: boolean } | null)?.ok !== false);
  return { at: at.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }), by: !log ? "unknown" : log.action === action ? "auto" : "manual" };
}

/**
 * The same email the server would send, for staff to copy into their own mail app. The certificate PDF is
 * downloaded separately and attached by hand. `autoEnabled`: whether the server may send it instead.
 */
export async function emailDraft(donationId: string, kind: "certificate" | "rd"): Promise<EmailDraft | { error: string }> {
  const donation = await loadDonation(donationId);
  if (!donation.email) return { error: NO_EMAIL };
  if (!donation.certificate) return { error: "ยังไม่ได้ออกใบอนุโมทนาบัตร" };
  const settings = await getCertificateSettings();
  const values = templateValues(donation);
  const shared = { to: donation.email, autoEnabled: settings.emailAutoSend, lastSent: await lastSent(donation, kind) };
  return kind === "certificate"
    ? { ...shared, subject: fillTemplate(settings.certificateEmailSubject, values), body: fillTemplate(settings.certificateEmailBody, values), attachmentName: pdfFileName(donation.certificate.documentNo) }
    : { ...shared, subject: fillTemplate(settings.rdEmailSubject, values), body: fillTemplate(settings.rdEmailBody, values), attachmentName: null };
}

/** Records an email that staff sent themselves. */
export async function markEmailSentManually(donationId: string, kind: "certificate" | "rd") {
  const now = new Date();
  if (kind === "certificate") await prisma.acknowledgementCertificate.update({ where: { donationId }, data: { emailSentStatus: "SENT", emailSentAt: now } });
  else await prisma.donation.update({ where: { donationId }, data: { rdConfirmEmailSentAt: now } });
}
