"use client";

import { useState } from "react";
import { useConfirmedAction } from "@/app/components/feedback";
import { changeDonationStatus, deleteDonation } from "../manage-actions";

const STATUS_OPTIONS = [
  { value: "PENDING_SLIP_CHECK", label: "รอตรวจสลิป" },
  { value: "WAITING_TREASURY_RD", label: "รอยืนยันกองคลัง" },
  { value: "COMPLETED_RD", label: "ส่งสรรพากรแล้ว" },
  { value: "REJECTED", label: "ไม่อนุมัติ" },
] as const;

/** ADMIN only: correct the status or delete the donation. Both need a reason and are audited. */
export default function ManagePanel({ donationId, referenceNo, status, hasCertificate }: { donationId: string; referenceNo: string; status: string; hasCertificate: boolean }) {
  const [nextStatus, setNextStatus] = useState(status);
  const [typed, setTyped] = useState("");
  const statusLabel = STATUS_OPTIONS.find((option) => option.value === nextStatus)?.label ?? "";
  const change = useConfirmedAction(changeDonationStatus, {
    title: `เปลี่ยนสถานะเป็น “${statusLabel}”?`,
    content: "เป็นการแก้ไขโดยข้ามขั้นตอนปกติ ระบบจะบันทึกเหตุผลไว้ในประวัติ",
    okText: "เปลี่ยนสถานะ",
  });
  const remove = useConfirmedAction(deleteDonation, {
    title: `ลบรายการ ${referenceNo}?`,
    content: "ลบข้อมูลผู้บริจาค สลิป ใบอนุโมทนาบัตร และประวัติการส่งออกของรายการนี้ถาวร ย้อนกลับไม่ได้ (เลขที่ใบอนุโมทนาบัตรจะไม่ถูกนำกลับมาใช้)",
    okText: "ลบถาวร",
    danger: true,
  });
  const needsCertificate = (nextStatus === "WAITING_TREASURY_RD" || nextStatus === "COMPLETED_RD") && !hasCertificate;

  return (
    <section className="admin-panel mg-panel" aria-labelledby="manage-title">
      <div className="admin-panel-head"><h2 id="manage-title">จัดการรายการ (ผู้ดูแลระบบ)</h2></div>

      <form onSubmit={change.onSubmit} className="mg-form">
        <input type="hidden" name="donationId" value={donationId} />
        <label className="admin-field" htmlFor="mg-status">เปลี่ยนสถานะ</label>
        <select id="mg-status" name="status" className="admin-input" value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>
          {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}{option.value === status ? " (ปัจจุบัน)" : ""}</option>)}
        </select>
        {needsCertificate && <p className="admin-hint">รายการนี้ยังไม่มีใบอนุโมทนาบัตร ให้เปลี่ยนเป็น “รอตรวจสลิป” แล้วกดตรวจสลิปเพื่อยืนยันรับเงินตามปกติ</p>}
        {nextStatus === "PENDING_SLIP_CHECK" && hasCertificate && <p className="admin-hint">เลขที่ใบอนุโมทนาบัตรเดิมจะถูกเก็บไว้และใช้ต่อเมื่อยืนยันรับเงินอีกครั้ง</p>}
        <label className="admin-field" htmlFor="mg-status-reason">เหตุผล{nextStatus === "REJECTED" && " (บันทึกเป็นเหตุผลที่ไม่อนุมัติ)"}</label>
        <textarea id="mg-status-reason" name="reason" className="admin-input" rows={2} minLength={5} maxLength={1000} required placeholder="เช่น กดยืนยันผิดรายการ" />
        <button type="submit" className="admin-button admin-button-small" disabled={change.pending || nextStatus === status || needsCertificate}>{change.pending ? "กำลังบันทึก…" : "บันทึกสถานะ"}</button>
      </form>

      <form onSubmit={remove.onSubmit} className="mg-form mg-danger">
        <input type="hidden" name="donationId" value={donationId} />
        <p className="mg-danger-title">ลบรายการนี้</p>
        <label className="admin-field" htmlFor="mg-delete-reason">เหตุผลที่ลบ</label>
        <textarea id="mg-delete-reason" name="reason" className="admin-input" rows={2} minLength={5} maxLength={1000} required placeholder="เช่น ผู้บริจาคส่งข้อมูลซ้ำ" />
        <label className="admin-field" htmlFor="mg-confirm-ref">พิมพ์เลขอ้างอิง <strong>{referenceNo}</strong> เพื่อยืนยัน</label>
        <input id="mg-confirm-ref" name="confirmReference" className="admin-input" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
        <button type="submit" className="admin-button admin-button-small admin-button-danger" disabled={remove.pending || typed.trim() !== referenceNo}>{remove.pending ? "กำลังลบ…" : "ลบรายการถาวร"}</button>
      </form>
    </section>
  );
}
