"use client";

import { App, Modal } from "antd";
import { useId, useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import type { EmailDraft } from "@/lib/donor-notifications";
import { confirmManualEmail, getEmailDraft, regenerateCertificate, sendDonorEmail, type ReviewState } from "./actions";
import { EyeIcon } from "./icons";

type Mode = "manual" | "auto";
type Kind = "certificate" | "rd";

/** The donor gets two different emails; numbered so staff do not mix them up. */
const EMAILS: Record<Kind, { title: string; name: string; hint: string }> = {
  certificate: { title: "อีเมลฉบับที่ 1 · ใบอนุโมทนาบัตร", name: "ฉบับที่ 1", hint: "ใบอนุโมทนาบัตร (แนบ PDF)" },
  rd: { title: "อีเมลฉบับที่ 2 · ยืนยันนำส่งสรรพากร", name: "ฉบับที่ 2", hint: "แจ้งว่านำส่งสรรพากรแล้ว" },
};

/**
 * One button for emailing the donor, in one of two ways:
 * - "ส่งเอง": recipient, subject and body to copy into any mail app, plus the PDF to attach. The system
 *   cannot see that mail being sent, so staff record it with "บันทึกว่าส่งแล้ว".
 * - "ส่งอัตโนมัติ": the server sends it once staff press the button. Offered, and selected first, when the admin
 *   chose it in the settings; copying by hand stays available in case the mail server fails.
 * `kind` is the email shown first; pass both in `kinds` to let staff switch between them. With `icon`, the button
 * shows only the icon and `label` becomes its accessible name.
 */
export default function EmailDialog({ donationId, kind: initialKind, kinds = [initialKind], label, icon, className = "admin-button admin-button-small", disabled = false, allowRegenerate = false, onSent }: {
  donationId: string;
  kind: Kind;
  kinds?: Kind[];
  label: string;
  icon?: ReactNode;
  className?: string;
  disabled?: boolean;
  allowRegenerate?: boolean;
  onSent?: () => void;
}) {
  const { message } = App.useApp();
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [kind, setKind] = useState<Kind>(initialKind);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("manual");
  const [pending, startTransition] = useTransition();
  const name = useId();

  function show(next: Kind) {
    startTransition(async () => {
      const result = await getEmailDraft(donationId, next).catch(() => ({ error: "เปิดข้อมูลอีเมลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" }));
      if ("error" in result) {
        message.error(result.error);
        return;
      }
      startTransition(() => {
        setDraft(result);
        setKind(next);
        setMode(result.autoEnabled ? "auto" : "manual");
        setOpen(true);
      });
    });
  }

  function run(action: (previous: ReviewState, formData: FormData) => Promise<ReviewState>, onSuccess?: () => void) {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("donationId", donationId);
      formData.set("kind", kind);
      const result = await action(null, formData).catch((): ReviewState => ({ status: "error", message: "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" }));
      if (result?.status === "success") {
        message.success(result.message);
        onSuccess?.();
      } else if (result) message.error(result.message);
    });
  }
  const finish = () => {
    setOpen(false);
    onSent?.();
  };

  const attachment = draft?.attachmentName && (
    <div className="em-file">
      <div><strong>ไฟล์แนบ</strong><span>{draft.attachmentName}</span>{allowRegenerate && <small>แก้ลายเซ็น ผู้ลงนาม หรือข้อความบนใบแล้ว? กด “สร้าง PDF ใหม่” เพื่อให้ไฟล์นี้ใช้แบบล่าสุด (เลขที่เดิม)</small>}</div>
      <span className="em-file-actions">
        <a className="admin-button admin-button-small admin-button-ghost em-view" href={`/admin/certificates/${donationId}`} target="_blank" rel="noopener noreferrer"><EyeIcon /> ดู PDF</a>
        {allowRegenerate && <button type="button" className="admin-button admin-button-small admin-button-ghost" disabled={pending} onClick={() => run(regenerateCertificate)}>สร้าง PDF ใหม่</button>}
        <a className="admin-button admin-button-small" href={`/admin/certificates/${donationId}?download=1`}>ดาวน์โหลด PDF</a>
      </span>
    </div>
  );

  return (
    <>
      <button type="button" className={className} onClick={() => show(initialKind)} disabled={disabled || pending} aria-label={icon ? label : undefined} title={icon ? label : undefined}>{icon ?? (pending && !open ? "กำลังเปิด…" : label)}</button>
      <Modal
        open={open && !!draft}
        title={EMAILS[kind].title}
        onCancel={() => { if (!pending) setOpen(false); }}
        width={640}
        centered
        mask={{ closable: false }}
        destroyOnHidden
        className="em-modal"
        footer={
          <div className="em-footer">
            <button type="button" className="admin-button admin-button-ghost" disabled={pending} onClick={() => setOpen(false)}>ปิด</button>
            {mode === "manual"
              ? <button type="button" className="admin-button" disabled={pending} onClick={() => run(confirmManualEmail, finish)}>{draft?.lastSent ? "บันทึกว่าส่งอีกครั้งแล้ว" : "บันทึกว่าส่งแล้ว"}</button>
              : <button type="button" className="admin-button" disabled={pending} onClick={() => run(sendDonorEmail, finish)}>{pending ? "กำลังส่ง…" : "ส่งอีเมลเลย"}</button>}
          </div>
        }
      >
        {draft && (
          <>
            {kinds.length > 1 && (
              <fieldset className="em-modes">
                <legend className="admin-sr-only">เลือกอีเมล</legend>
                {kinds.map((option) => (
                  <label key={option} className="em-mode">
                    <input type="radio" name={`${name}-kind`} checked={kind === option} disabled={pending} onChange={() => show(option)} />
                    <span><strong>{EMAILS[option].name}</strong><small>{EMAILS[option].hint}</small></span>
                  </label>
                ))}
              </fieldset>
            )}
            {draft.lastSent && (
              <p className="em-sent" role="note">
                <strong>อีเมลนี้เคยส่งแล้ว</strong> {draft.lastSent.at}{draft.lastSent.by !== "unknown" && (draft.lastSent.by === "auto" ? " · ระบบส่งให้" : " · เจ้าหน้าที่กดบันทึกว่าส่งเอง")}
              </p>
            )}
            {draft.autoEnabled && <fieldset className="em-modes">
              <legend className="admin-sr-only">วิธีส่งอีเมล</legend>
              <label className="em-mode">
                <input type="radio" name={name} checked={mode === "manual"} onChange={() => setMode("manual")} />
                <span><strong>ส่งเอง</strong><small>คัดลอกข้อความไปวางในอีเมลของคุณ</small></span>
              </label>
              <label className="em-mode">
                <input type="radio" name={name} checked={mode === "auto"} onChange={() => setMode("auto")} />
                <span><strong>ส่งอัตโนมัติ</strong><small>ระบบส่งให้ทันทีที่กดส่ง</small></span>
              </label>
            </fieldset>}
            {mode === "manual" ? (
              <>
                <CopyField key={`${kind}-to`} label="ผู้รับ" value={draft.to} />
                <CopyField key={`${kind}-subject`} label="หัวเรื่อง" value={draft.subject} />
                <CopyField key={`${kind}-body`} label="เนื้อหา" value={draft.body} multiline />
                {attachment}
                <p className="em-note">{draft.attachmentName ? "แนบไฟล์ PDF แล้วส่งอีเมล" : "อีเมลนี้ไม่ต้องแนบไฟล์"} เมื่อส่งเสร็จให้กลับมากด “{draft.lastSent ? "บันทึกว่าส่งอีกครั้งแล้ว" : "บันทึกว่าส่งแล้ว"}” ปุ่มนี้บันทึกสถานะเท่านั้น ไม่ได้ส่งอีเมล</p>
              </>
            ) : (
              <>
                <dl className="em-summary"><dt>ผู้รับ</dt><dd>{draft.to}</dd><dt>หัวเรื่อง</dt><dd>{draft.subject}</dd></dl>
                {attachment}
              </>
            )}
          </>
        )}
      </Modal>
    </>
  );
}

/** A read-only value with a copy button. */
function CopyField({ label, value, multiline = false }: { label: string; value: string; multiline?: boolean }): ReactNode {
  const { message } = App.useApp();
  const id = useId();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      // The Clipboard API only exists on HTTPS and localhost; on plain HTTP copy the selected field instead.
      field.current?.select();
      ok = document.execCommand("copy");
    }
    setCopied(ok);
    // Success shows on the button itself: a toast would cover the next field to copy.
    if (!ok) message.error("คัดลอกไม่สำเร็จ เลือกข้อความแล้วกด Ctrl+C");
  }

  const shared = { id, ref: field, className: "admin-input", value, readOnly: true, onFocus: () => field.current?.select() };
  return (
    <div className="em-field">
      <div className="em-field-head">
        <label htmlFor={id}>{label}</label>
        <button type="button" className="admin-button admin-button-small admin-button-ghost" aria-label={`คัดลอก${label}`} onClick={copy}>{copied ? "คัดลอกแล้ว ✓" : "คัดลอก"}</button>
      </div>
      <span className="admin-sr-only" role="status">{copied ? `คัดลอก${label}แล้ว` : ""}</span>
      {multiline ? <textarea {...shared} rows={8} /> : <input {...shared} />}
    </div>
  );
}
