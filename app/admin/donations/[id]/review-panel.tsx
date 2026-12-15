"use client";

import { App } from "antd";
import { useState, useTransition } from "react";
import { revealTaxId } from "../actions";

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
