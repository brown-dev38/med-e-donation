"use client";

import { App } from "antd";
import { createContext, useContext, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { downloadFile } from "@/app/components/download";
import { useConfirm } from "@/app/components/feedback";
import { exportDonations } from "./export-actions";

export type ExportFormat = "xlsx" | "pdf";
const FORMAT_LABEL: Record<ExportFormat, string> = { xlsx: "Excel", pdf: "PDF" };

/**
 * Exports donations for the finance office and downloads the file. The download starts from the
 * click, never from an Effect (Next.js re-runs Effects of a page shown again, which would repeat it).
 */
export function useExportDownload() {
  const confirm = useConfirm();
  const { message } = App.useApp();
  const [pending, startTransition] = useTransition();

  async function exportAndDownload(ids: string[], format: ExportFormat, alreadyExported = 0) {
    if (ids.length === 0) return false;
    const ok = await confirm({
      title: `ส่งออก ${FORMAT_LABEL[format]} ${ids.length.toLocaleString("th-TH")} รายการ?`,
      content: alreadyExported > 0
        ? `มี ${alreadyExported.toLocaleString("th-TH")} รายการที่เคยส่งออกแล้ว จะถูกส่งออกซ้ำในไฟล์นี้ด้วย`
        : "รายการในไฟล์จะถูกทำเครื่องหมายว่า “ส่งออกแล้ว”",
      okText: `ส่งออก ${FORMAT_LABEL[format]}`,
    });
    if (!ok) return false;
    return new Promise<boolean>((resolve) => {
      startTransition(async () => {
        const formData = new FormData();
        for (const id of ids) formData.append("donationId", id);
        const result = await exportDonations(null, formData).catch(() => null);
        if (result?.status === "success") {
          try {
            const sent = await downloadFile(`/admin/exports/${result.batchId}/download?format=${format}`);
            message.success(`ส่งออกชุด ${result.batchNo} (${result.count.toLocaleString("th-TH")} รายการ) แล้ว ดาวน์โหลด ${FORMAT_LABEL[format]} เรียบร้อย`);
            const unreadable = Number(sent.get("X-Unreadable-Tax-Ids")) || 0;
            if (unreadable > 0) message.warning(`มี ${unreadable.toLocaleString("th-TH")} รายการที่อ่านเลขผู้เสียภาษีเต็มไม่ได้ ในไฟล์เน้นสีแดงไว้`, 10);
          } catch {
            message.error(`บันทึกชุด ${result.batchNo} แล้ว แต่สร้างไฟล์ไม่สำเร็จ กรุณาส่งออกอีกครั้ง`, 8);
          }
          resolve(true);
        } else {
          message.error(result?.message ?? "สร้างไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
          resolve(false);
        }
      });
    });
  }

  return { exportAndDownload, pending };
}

type Selection = {
  selected: Set<string>;
  exportable: string[];
  toggle: (id: string, on: boolean) => void;
  setMany: (ids: string[], on: boolean) => void;
};

const SelectionContext = createContext<Selection | null>(null);

/** Holds the ticked rows of the donation table. `exportable` = rows on this page whose payment is confirmed. */
export function ExportSelectionProvider({ exportable, exported, children }: { exportable: string[]; exported: string[]; children: ReactNode }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Rows can leave the page (tab change, live refresh): only count rows still listed.
  const selected = new Set([...picked].filter((id) => exportable.includes(id)));
  const toggle = (id: string, on: boolean) => setPicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
  const setMany = (ids: string[], on: boolean) => setPicked((current) => { const next = new Set(current); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; });
  return (
    <SelectionContext.Provider value={{ selected, exportable, toggle, setMany }}>
      <ExportBar exported={exported} clear={() => setPicked(new Set())} />
      {children}
    </SelectionContext.Provider>
  );
}

function ExportBar({ exported, clear }: { exported: string[]; clear: () => void }) {
  const selection = useContext(SelectionContext)!;
  const { exportAndDownload, pending } = useExportDownload();
  const ids = [...selection.selected];
  const alreadyExported = ids.filter((id) => exported.includes(id)).length;
  const notExported = selection.exportable.filter((id) => !exported.includes(id));
  if (selection.exportable.length === 0) return null;

  async function run(format: ExportFormat) {
    if (await exportAndDownload(ids, format, alreadyExported)) clear();
  }

  return (
    <div className={`dx-bar ${ids.length > 0 ? "is-active" : ""}`} role="region" aria-label="ส่งออกให้กองคลัง">
      <div className="dx-bar-text">
        {ids.length > 0
          ? <><strong>เลือก {ids.length.toLocaleString("th-TH")} รายการ</strong>{alreadyExported > 0 && <span> · เคยส่งออกแล้ว {alreadyExported.toLocaleString("th-TH")}</span>}</>
          : <>ติ๊กเลือกรายการ (คนเดียวหรือหลายคน) เพื่อส่งออกให้กองคลัง</>}
      </div>
      <div className="dx-bar-actions">
        {notExported.length > 0 && <button type="button" className="admin-button admin-button-small admin-button-ghost" onClick={() => selection.setMany(notExported, true)} disabled={pending}>เลือกที่ยังไม่ส่งออก ({notExported.length.toLocaleString("th-TH")})</button>}
        {ids.length > 0 && <button type="button" className="admin-inline-link dx-clear" onClick={clear} disabled={pending}>ล้างที่เลือก</button>}
        <button type="button" className="admin-button admin-button-small" disabled={ids.length === 0 || pending} onClick={() => run("xlsx")}>{pending ? "กำลังสร้างไฟล์…" : "ส่งออก Excel"}</button>
        <button type="button" className="admin-button admin-button-small" disabled={ids.length === 0 || pending} onClick={() => run("pdf")}>{pending ? "กำลังสร้างไฟล์…" : "ส่งออก PDF"}</button>
      </div>
    </div>
  );
}

export function SelectAllCheckbox() {
  const selection = useContext(SelectionContext);
  if (!selection || selection.exportable.length === 0) return null;
  const all = selection.exportable.every((id) => selection.selected.has(id));
  return <input type="checkbox" className="dx-check" aria-label="เลือกทุกรายการที่ส่งออกได้ในหน้านี้" checked={all} onChange={(event) => selection.setMany(selection.exportable, event.target.checked)} />;
}

export function RowCheckbox({ id, label }: { id: string; label: string }) {
  const selection = useContext(SelectionContext);
  if (!selection) return null;
  return <input type="checkbox" className="dx-check" aria-label={`เลือก ${label}`} checked={selection.selected.has(id)} onChange={(event) => selection.toggle(id, event.target.checked)} />;
}
