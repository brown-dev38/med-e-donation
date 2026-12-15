"use client";

import { App, Modal } from "antd";
import { useRef, useState, useTransition } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { importStudentFile, previewStudentImport, type ImportPreviewRow } from "./actions";
import PagedTable from "../paged-table";

const STATUS_TEXT: Record<ImportPreviewRow["status"], string> = {
  new: "จะเพิ่ม",
  existing: "มีอยู่แล้ว",
  repeated: "ซ้ำในไฟล์",
  error: "ข้อมูลไม่ถูกต้อง",
};
const ACCEPT = ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";

function FileIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" /><path d="M14 3v6h6M8.5 12.5l4 5M12.5 12.5l-4 5" />
    </svg>
  );
}

/**
 * Import students from Excel/CSV in two steps: the server reads the file and returns a preview
 * (new / already listed / repeated / invalid); on confirm the server reads the same file again and
 * adds only the new rows.
 */
export function StudentImportPanel() {
  const { message } = App.useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ fileName: string; rows: ImportPreviewRow[] } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, startReading] = useTransition();
  const [importing, startImporting] = useTransition();

  const formDataFor = (chosen: File) => {
    const formData = new FormData();
    formData.set("file", chosen);
    return formData;
  };

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    if (!/\.(xlsx|csv)$/i.test(chosen.name)) {
      message.error(/\.xls$/i.test(chosen.name) ? "ไฟล์ .xls (Excel รุ่นเก่า) ยังไม่รองรับ กรุณาบันทึกเป็น .xlsx หรือ .csv" : "รองรับเฉพาะไฟล์ .xlsx หรือ .csv");
      return;
    }
    setFile(chosen);
    startReading(async () => {
      const result = await previewStudentImport(null, formDataFor(chosen));
      if (result?.status === "error") message.error(result.message);
      else if (result) setPreview({ fileName: result.fileName, rows: result.rows });
    });
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    choose(event.target.files?.[0]);
    event.target.value = ""; // allow picking the same file again after a fix
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files?.[0]);
  }

  function runImport() {
    if (!file) return;
    startImporting(async () => {
      const result = await importStudentFile(null, formDataFor(file));
      if (result?.status === "error") message.error(result.message);
      else if (result) {
        message.success(result.message);
        setPreview(null);
        setFile(null);
      }
    });
  }

  const rows = preview?.rows ?? [];
  const count = (status: ImportPreviewRow["status"]) => rows.filter((row) => row.status === status).length;
  const toAdd = count("new");

  return (
    <section className="admin-panel st-import" aria-labelledby="import-title">
      <div className="admin-panel-head">
        <h2 id="import-title">นำเข้าจากไฟล์ Excel</h2>
        <a href="/admin/settings/students/template" download>ดาวน์โหลดไฟล์ตัวอย่าง ↓</a>
      </div>
      <div
        className={`st-drop ${dragging ? "is-dragging" : ""}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span className="st-drop-icon"><FileIcon /></span>
        <div className="st-drop-copy">
          <strong>{reading ? "กำลังอ่านไฟล์…" : "ลากไฟล์มาวาง หรือเลือกไฟล์"}</strong>
          <span>รองรับ .xlsx และ .csv ไม่เกิน 2 MB · ครั้งละไม่เกิน 500 รายชื่อ</span>
        </div>
        <button type="button" className="admin-button admin-button-small" onClick={() => inputRef.current?.click()} disabled={reading || importing}>เลือกไฟล์</button>
        <input ref={inputRef} type="file" accept={ACCEPT} className="admin-sr-only" tabIndex={-1} onChange={onPick} aria-label="เลือกไฟล์รายชื่อนิสิต" />
      </div>
      <p className="admin-hint">แถวแรกเป็นหัวคอลัมน์: <strong>รหัสนิสิต</strong>, <strong>ชื่อ–นามสกุล</strong> (หรือแยกเป็น คำนำหน้า / ชื่อ / นามสกุล), <strong>ชั้นปี</strong>, <strong>หลักสูตร</strong> บังคับเฉพาะชื่อ ระบบจะแสดงตัวอย่างให้ตรวจก่อนนำเข้า</p>

      <Modal
        open={!!preview}
        onCancel={() => { if (!importing) setPreview(null); }}
        title={`ตรวจสอบก่อนนำเข้า · ${preview?.fileName ?? ""}`}
        width={860}
        centered
        destroyOnHidden
        footer={
          <div className="admin-modal-actions">
            <button type="button" className="admin-button admin-button-ghost" onClick={() => setPreview(null)} disabled={importing}>ยกเลิก</button>
            <button type="button" className="admin-button" onClick={runImport} disabled={toAdd === 0 || importing}>{importing ? "กำลังนำเข้า…" : `นำเข้า ${toAdd.toLocaleString("th-TH")} รายชื่อ`}</button>
          </div>
        }
      >
        <div className="st-summary" role="status">
          <span className="st-chip st-chip-new">จะเพิ่ม {toAdd.toLocaleString("th-TH")}</span>
          {count("existing") + count("repeated") > 0 && <span className="st-chip st-chip-skip">ข้าม (มีอยู่แล้ว/ซ้ำ) {(count("existing") + count("repeated")).toLocaleString("th-TH")}</span>}
          {count("error") > 0 && <span className="st-chip st-chip-error">ข้อมูลไม่ถูกต้อง {count("error").toLocaleString("th-TH")}</span>}
        </div>
        <PagedTable
          wrapClassName="st-preview"
          size={20}
          head={<tr><th scope="col">แถว</th><th scope="col">รหัสนิสิต</th><th scope="col">ชื่อ–นามสกุล</th><th scope="col">ชั้นปี</th><th scope="col">หลักสูตร</th><th scope="col">ผล</th></tr>}
          rows={rows.map((row) => (
                <tr key={row.line} className={`st-row-${row.status}`}>
                  <td className="admin-muted">{row.line}</td>
                  <td className="admin-mono">{row.studentCode ?? "—"}</td>
                  <td>{row.fullName || <span className="admin-muted">—</span>}</td>
                  <td>{row.yearLevel ?? "—"}</td>
                  <td>{row.program ?? "—"}</td>
                  <td><span className={`st-status st-status-${row.status}`}>{STATUS_TEXT[row.status]}</span>{row.error && <small>{row.error}</small>}</td>
                </tr>
              ))}
        />
        {count("error") > 0 && <p className="admin-hint">แถวที่ข้อมูลไม่ถูกต้องจะถูกข้าม แก้ในไฟล์แล้วนำเข้าอีกครั้งได้ (รายชื่อที่นำเข้าแล้วจะไม่ซ้ำ)</p>}
      </Modal>
    </section>
  );
}
