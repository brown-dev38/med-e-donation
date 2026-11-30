"use client";

import { Modal } from "antd";
import { useState } from "react";
import { useConfirmedAction } from "@/app/components/feedback";
import { deleteDonationFromList } from "./manage-actions";

export type DeleteTarget = { donationId: string; referenceNo: string; donorName: string; amount: string; statusLabel: string; documentNo: string | null };

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}

/**
 * ADMIN only: deletes a donation from the list. Same safeguards as the detail page: a reason (kept in
 * the audit log) and typing the reference number. The list stays on the same tab and page afterwards.
 */
export default function DeleteDonationButton({ target }: { target: DeleteTarget }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const close = () => { setOpen(false); setTyped(""); };
  // Typing the reference number is the confirmation, so no extra confirm modal (options: null).
  const { onSubmit, pending } = useConfirmedAction<Awaited<ReturnType<typeof deleteDonationFromList>>>(async (previous, formData) => {
    const result = await deleteDonationFromList(previous, formData);
    if (result?.status === "success") close();
    return result;
  }, null);

  return (
    <>
      <button type="button" className="dl-icon-button dl-icon-danger" onClick={() => setOpen(true)} aria-label={`ลบ ${target.referenceNo}`} title="ลบรายการ">
        <TrashIcon />
      </button>
      <Modal open={open} onCancel={close} title={`ลบรายการ ${target.referenceNo}?`} footer={null} destroyOnHidden centered width={520}>
        <form onSubmit={onSubmit} className="admin-modal-form dl-delete-form">
          <input type="hidden" name="donationId" value={target.donationId} />
          <dl className="dl-delete-summary">
            <div><dt>ผู้บริจาค</dt><dd>{target.donorName}</dd></div>
            <div><dt>จำนวนเงิน</dt><dd>{target.amount} บาท</dd></div>
            <div><dt>สถานะ</dt><dd>{target.statusLabel}</dd></div>
            {target.documentNo && <div><dt>ใบอนุโมทนาบัตร</dt><dd>{target.documentNo}</dd></div>}
          </dl>
          <p className="admin-hint-warn">ลบข้อมูลผู้บริจาค สลิป ใบอนุโมทนาบัตร และประวัติการส่งออกของรายการนี้ถาวร ย้อนกลับไม่ได้ (เลขที่ใบอนุโมทนาบัตรจะไม่ถูกนำกลับมาใช้) ระบบจะเก็บเหตุผลไว้ในประวัติ</p>
          <div className="admin-field-block">
            <label className="admin-field" htmlFor={`del-reason-${target.donationId}`}>เหตุผลที่ลบ</label>
            <textarea id={`del-reason-${target.donationId}`} name="reason" className="admin-input" rows={2} minLength={5} maxLength={1000} required placeholder="เช่น ผู้บริจาคส่งข้อมูลซ้ำ" />
          </div>
          <div className="admin-field-block">
            <label className="admin-field" htmlFor={`del-ref-${target.donationId}`}>พิมพ์เลขอ้างอิง <strong>{target.referenceNo}</strong> เพื่อยืนยัน</label>
            <input id={`del-ref-${target.donationId}`} name="confirmReference" className="admin-input" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="admin-button admin-button-ghost" onClick={close}>ยกเลิก</button>
            <button type="submit" className="admin-button admin-button-danger" disabled={pending || typed.trim() !== target.referenceNo}>{pending ? "กำลังลบ…" : "ลบถาวร"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
