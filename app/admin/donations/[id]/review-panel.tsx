"use client";

import { App } from "antd";
import { useState, useTransition } from "react";
import { useConfirmedAction } from "@/app/components/feedback";
import { revealTaxId, sendDonorEmail } from "../actions";

/** Sends (or resends) the certificate email or the RD confirmation from the detail page. */
export function SendEmail({ donationId, kind, label, allowRegenerate = false }: { donationId: string; kind: "certificate" | "rd"; label: string; allowRegenerate?: boolean }) {
  const { onSubmit, pending } = useConfirmedAction(sendDonorEmail, { title: `${label}?`, content: "ระบบจะส่งอีเมลถึงผู้บริจาค", okText: "ส่งอีเมล" });
  return (
    <form onSubmit={onSubmit} className="admin-resend">
      <input type="hidden" name="donationId" value={donationId} />
      <input type="hidden" name="kind" value={kind} />
      {allowRegenerate && <label><input type="checkbox" name="regenerate" /> สร้าง PDF ใหม่ตามการตั้งค่าล่าสุด</label>}
      <button type="submit" className="admin-button admin-button-small admin-button-ghost" disabled={pending}>{pending ? "กำลังส่ง…" : label}</button>
    </form>
  );
}

export function TaxIdReveal({ donationId, masked }: { donationId: string; masked: string }) {
  const [value, setValue] = useState<string | null>(null);
  const { message } = App.useApp();
  const [pending, startTransition] = useTransition();

  function reveal() {
    startTransition(async () => {
      const result = await revealTaxId(donationId);
      if ("taxId" in result) setValue(result.taxId);
      else message.error(result.error);
    });
  }

  return (
    <span className="admin-taxid">
      <span className="admin-mono">{value ?? masked}</span>
      {value ? (
        <button type="button" onClick={() => setValue(null)}>ซ่อน</button>
      ) : (
        <button type="button" onClick={reveal} disabled={pending} title="การดูเลขเต็มจะถูกบันทึกในประวัติ">{pending ? "กำลังโหลด…" : "แสดงเลขเต็ม"}</button>
      )}
    </span>
  );
}
