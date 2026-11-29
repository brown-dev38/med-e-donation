"use client";

import { App, Modal } from "antd";
import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { useConfirm } from "@/app/components/feedback";
import { useExportDownload, type ExportFormat } from "./export-selection";
import { approveRdSubmission, approveSlip, rejectSlip, sendDonorEmail } from "./actions";
import { TaxIdReveal } from "./[id]/review-panel";
import MailtoButton from "./mailto-button";
import type { ReviewItem } from "./review-item";
import { STEP_PAYMENT, STEP_RD } from "./steps";

type Stage = "review" | "paid" | "rd-done";
type Open = (item: ReviewItem) => void;

const ReviewContext = createContext<Open | null>(null);

const CHECKS = [
  { name: "checkSlip", label: "ยอดเงินและวัน–เวลาในสลิปตรงกับรายการเงินเข้าใน Book Bank" },
  { name: "checkName", label: "ชื่อผู้บริจาคตรงกับชื่อผู้โอนในสลิป / Book Bank" },
  { name: "checkTaxId", label: "เลขผู้เสียภาษี 13 หลักถูกต้องตามที่ผู้บริจาคแจ้ง" },
];

/** Opens the review modal for a row. Rendered inside a table cell; the modal itself lives in the provider. */
export function ReviewButton({ item, className = "admin-button admin-button-small" }: { item: ReviewItem; className?: string }) {
  const open = useContext(ReviewContext);
  const label = item.status === "PENDING_SLIP_CHECK" ? "ตรวจสลิป" : item.status === "WAITING_TREASURY_RD" ? STEP_RD : "ดำเนินการ";
  return <button type="button" className={className} onClick={() => open?.(item)} aria-label={`${label} ${item.referenceNo}`}>{label}</button>;
}

/**
 * Holds the review modal above the table, so the modal (and the pop-up that follows a confirmation)
 * stays open when the row leaves the list after the server refreshes it.
 */
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ReviewItem | null>(null);
  const [stage, setStage] = useState<Stage>("review");
  const [documentNo, setDocumentNo] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const [reason, setReason] = useState("");
  const [keyed, setKeyed] = useState(false);
  const confirm = useConfirm();
  const { message } = App.useApp();

  function open(next: ReviewItem) {
    setItem(next);
    setStage("review");
    setDocumentNo(next.documentNo);
    setDone(new Set());
    setChecked({});
    setMode("approve");
    setReason("");
    setKeyed(false);
  }

  /** Runs a server action with the given fields and toasts its result. */
  async function run<R extends { status: string; message?: string } | null>(key: string, action: (previous: null, formData: FormData) => Promise<R>, fields: Record<string, string>) {
    const formData = new FormData();
    for (const [name, value] of Object.entries(fields)) formData.set(name, value);
    setBusy(key);
    try {
      const result = await action(null, formData);
      if (result?.message) (result.status === "error" ? message.error : message.success)(result.message);
      return result;
    } catch {
      message.error("ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      return null;
    } finally {
      setBusy(null);
    }
  }
  const markDone = (key: string) => setDone((current) => new Set(current).add(key));

  async function confirmPayment() {
    if (!item) return;
    const ok = await confirm({ title: `${STEP_PAYMENT}?`, content: "ระบบจะออกเลขที่ใบอนุโมทนาบัตรและเปลี่ยนสถานะเป็น “รอยืนยันกองคลัง” จากนั้นเลือกส่งอีเมล ดาวน์โหลดใบอนุโมทนาบัตร หรือส่งออก Excel / PDF ให้กองคลังได้", okText: STEP_PAYMENT });
    if (!ok) return;
    const result = await run("approve", approveSlip, { donationId: item.donationId, ...Object.fromEntries(CHECKS.map((check) => [check.name, "on"])) });
    if (result?.status === "success") {
      setDocumentNo(result.documentNo ?? null);
      setStage("paid");
    }
  }

  async function reject() {
    if (!item) return;
    const ok = await confirm({ title: "ยืนยันไม่อนุมัติรายการนี้?", content: "สถานะจะเปลี่ยนเป็น “ไม่อนุมัติ” และย้อนกลับไม่ได้", okText: "ไม่อนุมัติ", danger: true });
    if (!ok) return;
    const result = await run("reject", rejectSlip, { donationId: item.donationId, reason });
    if (result?.status === "success") setItem(null);
  }

  async function confirmRd() {
    if (!item) return;
    const ok = await confirm({ title: `${STEP_RD}?`, content: "สถานะจะเปลี่ยนเป็น “ส่งสรรพากรแล้ว” จากนั้นเลือกส่งข้อความยืนยันถึงผู้บริจาคได้", okText: "ยืนยัน" });
    if (!ok) return;
    const result = await run("rd", approveRdSubmission, { donationId: item.donationId, checkKeyed: "on" });
    if (result?.status === "success") setStage("rd-done");
  }

  async function sendEmail(kind: "certificate" | "rd") {
    if (!item) return;
    const result = await run(kind, sendDonorEmail, { donationId: item.donationId, kind });
    if (result?.status === "success") markDone(kind);
  }

  const { exportAndDownload, pending: exporting } = useExportDownload();
  async function exportFile(format: ExportFormat) {
    if (!item) return;
    if (await exportAndDownload([item.donationId], format, item.exported || done.has("exported") ? 1 : 0)) markDone("exported");
  }
  const exportButtons = (
    <span className="rv-export-buttons">
      <button type="button" className="admin-button admin-button-small admin-button-ghost" disabled={!!busy || exporting} onClick={() => exportFile("xlsx")}>Excel</button>
      <button type="button" className="admin-button admin-button-small admin-button-ghost" disabled={!!busy || exporting} onClick={() => exportFile("pdf")}>PDF</button>
    </span>
  );

  const allChecked = CHECKS.every((check) => checked[check.name]);
  const certificateUrl = item ? `/admin/certificates/${item.donationId}?download=1` : "";

  let title: ReactNode = null;
  let body: ReactNode = null;
  if (item && stage === "review" && item.status === "PENDING_SLIP_CHECK") {
    title = `ตรวจสลิป · ${item.referenceNo}`;
    body = (
      <ReviewLayout item={item}>
        <div className="admin-review-tabs" role="group" aria-label="ผลการตรวจ">
          <button type="button" aria-pressed={mode === "approve"} onClick={() => setMode("approve")}>{STEP_PAYMENT}</button>
          <button type="button" aria-pressed={mode === "reject"} onClick={() => setMode("reject")}>ไม่อนุมัติ</button>
        </div>
        {mode === "approve" ? (
          <>
            <fieldset className="admin-checklist">
              <legend>ยืนยันว่าตรวจสอบแล้ว</legend>
              {CHECKS.map((check) => (
                <label key={check.name}>
                  <input type="checkbox" checked={!!checked[check.name]} onChange={(event) => setChecked({ ...checked, [check.name]: event.target.checked })} />
                  <span>{check.label}</span>
                </label>
              ))}
            </fieldset>
            <button type="button" className="admin-button admin-button-block" disabled={!allChecked || !!busy} onClick={confirmPayment}>{busy === "approve" ? "กำลังบันทึก…" : `${STEP_PAYMENT}และออกใบอนุโมทนาบัตร`}</button>
          </>
        ) : (
          <>
            <label className="admin-field" htmlFor="review-reason">เหตุผลที่ไม่อนุมัติ (แจ้งผู้บริจาคเมื่อติดต่อกลับ)</label>
            <textarea id="review-reason" rows={4} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="เช่น ไม่พบยอดเงินเข้าใน Book Bank ตามวันเวลาที่แจ้ง" />
            <button type="button" className="admin-button admin-button-block admin-button-danger" disabled={reason.trim().length < 5 || !!busy} onClick={reject}>{busy === "reject" ? "กำลังบันทึก…" : "บันทึกว่าไม่อนุมัติ"}</button>
          </>
        )}
      </ReviewLayout>
    );
  } else if (item && stage === "review" && item.status === "WAITING_TREASURY_RD") {
    title = `${STEP_RD} · ${item.referenceNo}`;
    body = (
      <ReviewLayout item={item}>
        <p className="admin-review-note admin-review-lead">
          {item.needTaxDeduction
            ? "หลังกองคลังยืนยันและนำชื่อกับเลขผู้เสียภาษีกรอกลงระบบ e-Donation ของกรมสรรพากรแล้ว ให้กดยืนยัน"
            : "ผู้บริจาคไม่ประสงค์ใช้สิทธิ์ลดหย่อนภาษี กดยืนยันเพื่อปิดรายการ"}
        </p>
        <fieldset className="admin-checklist">
          <legend>ยืนยันว่าดำเนินการแล้ว</legend>
          <label>
            <input type="checkbox" checked={keyed} onChange={(event) => setKeyed(event.target.checked)} />
            <span>{item.needTaxDeduction ? "กองคลังยืนยันแล้ว และคีย์ข้อมูลเข้าระบบ e-Donation กรมสรรพากรเรียบร้อย" : "กองคลังยืนยันรายการนี้แล้ว"}</span>
          </label>
        </fieldset>
        <button type="button" className="admin-button admin-button-block" disabled={!keyed || !!busy} onClick={confirmRd}>{busy === "rd" ? "กำลังบันทึก…" : STEP_RD}</button>
        <div className="rv-side-links">
          <a href={certificateUrl} className="admin-inline-link">ดาวน์โหลดใบอนุโมทนาบัตร</a>
          <span className="rv-side-export">ส่งออกรายการนี้ให้กองคลัง{item.exported && " (เคยส่งออกแล้ว)"}: {exportButtons}</span>
        </div>
      </ReviewLayout>
    );
  } else if (item && stage === "paid") {
    title = "ยืนยันรับเงินเรียบร้อย";
    body = (
      <div className="rv-result">
        <div className="rv-result-head">
          <span className="rv-result-icon" aria-hidden="true">✓</span>
          <div><h3>ออกใบอนุโมทนาบัตรเลขที่ {documentNo ?? "—"}</h3><p>{item.donorName} · {item.amount} บาท · {item.referenceNo}</p></div>
        </div>
        <p className="admin-review-note">เลือกขั้นตอนต่อไป ทำภายหลังได้จากหน้ารายการบริจาค</p>
        <ul className="rv-actions">
          <li>
            <div><strong>ส่งใบอนุโมทนาบัตรทางอีเมล</strong><span>{item.email ?? "ผู้บริจาคไม่ได้ระบุอีเมล — ดาวน์โหลด PDF แล้วส่งทางช่องทางอื่น"}</span></div>
            <span className="rv-email-buttons">
              <button type="button" className="admin-button admin-button-small" disabled={!item.email || !!busy} onClick={() => sendEmail("certificate")}>{busy === "certificate" ? "กำลังส่ง…" : done.has("certificate") ? "ส่งแล้ว ✓ ส่งอีกครั้ง" : "ส่งอีเมล"}</button>
              {item.email && <MailtoButton donationId={item.donationId} kind="certificate" onSent={() => markDone("certificate")} />}
            </span>
          </li>
          <li>
            <div><strong>ดาวน์โหลดใบอนุโมทนาบัตร (PDF)</strong><span>ดาวน์โหลดซ้ำได้ตลอดจากหน้ารายการบริจาค</span></div>
            <a className="admin-button admin-button-small admin-button-ghost" href={certificateUrl} onClick={() => markDone("pdf")}>{done.has("pdf") ? "ดาวน์โหลดแล้ว ✓" : "ดาวน์โหลด"}</a>
          </li>
          <li>
            <div><strong>ส่งออกให้กองคลัง{done.has("exported") && " ✓"}</strong><span>{done.has("exported") ? "ส่งออกแล้ว — ส่งออกหลายรายการพร้อมกันได้จากตารางรายการบริจาค" : `เลือกเป็น Excel หรือ PDF${item.needTaxDeduction ? "" : " (ผู้บริจาคไม่ประสงค์ลดหย่อนภาษี)"}`}</span></div>
            {exportButtons}
          </li>
        </ul>
      </div>
    );
  } else if (item && stage === "rd-done") {
    const canEmail = item.needTaxDeduction && !!item.email;
    title = "ยืนยันนำส่งสรรพากรเรียบร้อย";
    body = (
      <div className="rv-result">
        <div className="rv-result-head">
          <span className="rv-result-icon" aria-hidden="true">✓</span>
          <div><h3>สถานะ: ส่งสรรพากรแล้ว</h3><p>{item.donorName} · {item.amount} บาท · {item.referenceNo}</p></div>
        </div>
        <ul className="rv-actions">
          <li>
            <div>
              <strong>ส่งข้อความยืนยันถึงผู้บริจาค</strong>
              <span>{!item.needTaxDeduction ? "ไม่ต้องส่ง — ผู้บริจาคไม่ประสงค์ลดหย่อนภาษี" : item.email ? `แจ้งว่านำส่งข้อมูล e-Donation แล้ว ไปที่ ${item.email}` : "ผู้บริจาคไม่ได้ระบุอีเมล — แจ้งทางโทรศัพท์ " + item.phone}</span>
            </div>
            <span className="rv-email-buttons">
              <button type="button" className="admin-button admin-button-small" disabled={!canEmail || !!busy} onClick={() => sendEmail("rd")}>{busy === "rd" ? "กำลังส่ง…" : done.has("rd") ? "ส่งแล้ว ✓ ส่งอีกครั้ง" : "ส่งข้อความยืนยัน"}</button>
              {canEmail && <MailtoButton donationId={item.donationId} kind="rd" onSent={() => markDone("rd")} />}
            </span>
          </li>
        </ul>
      </div>
    );
  }

  return (
    <ReviewContext.Provider value={open}>
      {children}
      <Modal
        open={!!item && !!body}
        title={title}
        onCancel={() => { if (!busy) setItem(null); }}
        footer={<button type="button" className="admin-button admin-button-ghost" onClick={() => setItem(null)} disabled={!!busy}>{stage === "review" ? "ยกเลิก" : "ปิด"}</button>}
        width={stage === "review" ? 1040 : 620}
        centered
        mask={{ closable: false }}
        destroyOnHidden
        className="rv-modal"
      >
        {body}
      </Modal>
    </ReviewContext.Provider>
  );
}

/** Slip on the left, the facts to compare on the right, then the step's form. */
function ReviewLayout({ item, children }: { item: ReviewItem; children: ReactNode }) {
  const slipUrl = `/admin/slips/${item.donationId}`;
  const rows: [string, ReactNode, boolean?][] = [
    ["จำนวนเงิน", `${item.amount} บาท`, true],
    ["วัน–เวลาที่โอน", item.transfer, true],
    ["ชื่อผู้บริจาค", item.donorName],
    ["ประเภท", item.donorType],
    ["เลขผู้เสียภาษี", <TaxIdReveal key="tax" donationId={item.donationId} masked={item.taxIdMasked} />],
    ["บัญชีรับเงิน", item.bankAccount || "—"],
    ["วัตถุประสงค์", item.fundName],
    ...(item.studentName ? [["นิสิตผู้รับทุน", item.studentName] as [string, string]] : []),
    ["อีเมล", item.email ?? "ไม่ได้ระบุ"],
    ["โทรศัพท์", item.phone],
    ["ลดหย่อนภาษี", item.needTaxDeduction ? "ต้องการ" : "ไม่ต้องการ"],
    ...(item.documentNo ? [["เลขที่ใบอนุโมทนาบัตร", item.documentNo] as [string, string]] : []),
    ["ส่งข้อมูลเมื่อ", item.createdAt],
  ];
  return (
    <div className="rv-grid">
      <figure className="rv-slip">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated image; must not go through the image optimizer cache */}
        <img src={slipUrl} alt={`สลิปโอนเงินของรายการ ${item.referenceNo}`} />
        <figcaption><a href={slipUrl} target="_blank" rel="noopener noreferrer" className="admin-inline-link">เปิดภาพเต็ม ↗</a> · <a href={`/admin/donations/${item.donationId}`} className="admin-inline-link">หน้ารายละเอียด</a></figcaption>
      </figure>
      <div className="rv-side">
        {item.possibleDuplicate && <p className="admin-warning" role="note"><strong>ตรวจสอบเป็นพิเศษ: สลิปอาจซ้ำกับรายการอื่น</strong> ดูรายการที่ตรงกันในหน้ารายละเอียด</p>}
        <table className="admin-table rv-facts">
          <caption className="admin-sr-only">ข้อมูลที่ต้องตรงกับสลิปและ Book Bank</caption>
          <tbody>{rows.map(([label, value, strong]) => <tr key={label} className={strong ? "rv-strong" : undefined}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody>
        </table>
        <div className="admin-review">{children}</div>
      </div>
    </div>
  );
}
