"use client";

import { useExportDownload, type ExportFormat } from "../export-selection";

/** "Export Excel / PDF" for one donation, in the header of the detail page and modal. */
export default function ExportButtons({ donationId, exported }: { donationId: string; exported: boolean }) {
  const { exportAndDownload, pending } = useExportDownload();
  const run = (format: ExportFormat) => exportAndDownload([donationId], format, exported ? 1 : 0);
  return (
    <div className="dd-export" role="group" aria-label="ส่งออกรายการนี้ให้กองคลัง">
      <button type="button" className="admin-button admin-button-small admin-button-ghost" disabled={pending} onClick={() => run("xlsx")}>{pending ? "กำลังสร้างไฟล์…" : "ส่งออก Excel"}</button>
      <button type="button" className="admin-button admin-button-small admin-button-ghost" disabled={pending} onClick={() => run("pdf")}>{pending ? "กำลังสร้างไฟล์…" : "ส่งออก PDF"}</button>
    </div>
  );
}
