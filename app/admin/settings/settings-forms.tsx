"use client";

import { Modal } from "antd";
import { startTransition, useActionState, useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useConfirmedAction, useResultToast } from "@/app/components/feedback";
import { addStudents, editStudent, saveCertificateSettings, updateStudent, type SettingsState } from "./actions";

/**
 * Submits without React's automatic form reset, so a validation error does not wipe what the
 * admin typed or ticked (a reset puts uncontrolled inputs back to their saved defaults).
 */
export function submitWithoutReset(action: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  };
}

/** Shows the action result as a toast (success or error). */
export function Message({ state }: { state: SettingsState }) {
  useResultToast(state);
  return null;
}

export function AddStudentsForm() {
  const [state, action, pending] = useActionState(addStudents, null);
  return (
    <form action={action} className="admin-panel">
      <div className="admin-panel-head"><h2>พิมพ์หรือวางรายชื่อ</h2></div>
      <label className="admin-field" htmlFor="students">หนึ่งบรรทัดต่อหนึ่งคน: รหัสนิสิต, ชื่อ–นามสกุล, ชั้นปี, หลักสูตร (บังคับเฉพาะชื่อ) วางจาก Excel ได้</label>
      <textarea className="admin-input" id="students" name="students" rows={6} placeholder={"65000001, นายสมชาย ใจดี, 3, แพทยศาสตรบัณฑิต\n66000002, นางสาวสมหญิง รักเรียน, 2, แพทยศาสตรบัณฑิต"} />
      <Message state={state} />
      <button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังเพิ่ม…" : "เพิ่มรายชื่อ"}</button>
    </form>
  );
}

export type CertificateSettingsForm = Record<
  "orgName" | "title" | "subtitle" | "bodyText" | "blessingText" | "footerNote" | "signerName" | "signerPosition" | "certificateEmailSubject" | "certificateEmailBody" | "rdEmailSubject" | "rdEmailBody",
  string
> & { hasSignature: boolean; emailAutoSend: boolean; mailDelivery: "smtp" | "outbox" | "none" };

export function CertificateSettingsEditor({ settings, fields }: { settings: CertificateSettingsForm; fields: Record<string, string> }) {
  const [state, action, pending] = useActionState(saveCertificateSettings, null);
  const text = (name: keyof CertificateSettingsForm, label: string, rows = 0, max = 255) => (
    <div className="admin-field-block">
      <label className="admin-field" htmlFor={name}>{label}</label>
      {rows ? <textarea className="admin-input" id={name} name={name} defaultValue={String(settings[name])} rows={rows} maxLength={max} /> : <input className="admin-input" id={name} name={name} defaultValue={String(settings[name])} maxLength={max} />}
    </div>
  );
  return (
    <form onSubmit={submitWithoutReset(action)} className="admin-settings-stack">
      <section className="admin-panel">
        <div className="admin-panel-head"><h2>ข้อความบนใบอนุโมทนาบัตร</h2><a href="/admin/settings/certificate/preview" target="_blank" rel="noopener noreferrer">ดูตัวอย่าง PDF (ตามที่บันทึกไว้) ↗</a></div>
        <div className="admin-two">{text("orgName", "ชื่อหน่วยงาน")}{text("title", "หัวเรื่อง")}</div>
        <div className="admin-two">{text("subtitle", "หัวเรื่องรอง (ภาษาอังกฤษ)")}{text("bodyText", "ข้อความก่อนชื่อผู้บริจาค")}</div>
        {text("blessingText", "คำอวยพร", 2, 1000)}
        {text("footerNote", "หมายเหตุท้ายเอกสาร", 2, 1000)}
      </section>
      <section className="admin-panel">
        <div className="admin-panel-head"><h2>ผู้ลงนาม</h2></div>
        <div className="admin-two">{text("signerName", "ชื่อผู้ลงนาม")}{text("signerPosition", "ตำแหน่ง")}</div>
        <div className="admin-signature">
          {settings.hasSignature
            // eslint-disable-next-line @next/next/no-img-element -- private admin-only image
            ? <img src="/admin/settings/signature" alt="ลายเซ็นปัจจุบัน" />
            : <span className="admin-hint">ยังไม่มีภาพลายเซ็น (ใบอนุโมทนาบัตรจะเว้นที่ว่างไว้)</span>}
          <div>
            <label className="admin-field" htmlFor="signature">อัปโหลดภาพลายเซ็น (PNG พื้นใส หรือ JPG ไม่เกิน 1 MB)</label>
            <input id="signature" name="signature" type="file" accept="image/png,image/jpeg" />
            {settings.hasSignature && <label className="admin-check"><input type="checkbox" name="removeSignature" /> ลบภาพลายเซ็น</label>}
          </div>
        </div>
      </section>
      <section className="admin-panel">
        <div className="admin-panel-head"><h2>อีเมลถึงผู้บริจาค</h2></div>
        <fieldset className="em-modes">
          <legend className="admin-field">วิธีส่งอีเมล</legend>
          <label className="em-mode">
            <input type="radio" name="emailSendMode" value="manual" defaultChecked={!settings.emailAutoSend} />
            <span><strong>ส่งเอง</strong><small>เจ้าหน้าที่คัดลอกข้อความและแนบ PDF ในอีเมลของตัวเอง แล้วบันทึกว่าส่งแล้ว</small></span>
          </label>
          <label className="em-mode">
            <input type="radio" name="emailSendMode" value="auto" defaultChecked={settings.emailAutoSend} disabled={settings.mailDelivery === "none" && !settings.emailAutoSend} />
            <span><strong>ส่งอัตโนมัติ</strong><small>เจ้าหน้าที่กดส่ง แล้วระบบส่งอีเมลพร้อม PDF ให้{settings.mailDelivery === "none" ? " — ต้องตั้งค่าเซิร์ฟเวอร์อีเมล (SMTP) ก่อน" : settings.mailDelivery === "outbox" ? " — ยังไม่ได้ตั้งค่า SMTP จึงเป็นโหมดทดสอบ ไม่ส่งออกจริง" : ""}</small></span>
          </label>
        </fieldset>
        <p className="admin-hint">ใช้ตัวแปรในวงเล็บปีกกาได้: {Object.entries(fields).map(([key, label]) => <code key={key} title={label}>{`{${key}}`}</code>)}</p>
        <h3 className="admin-subhead">ฉบับที่ 1 — ใบอนุโมทนาบัตร (แนบ PDF) ส่งจากหน้าต่างหลังยืนยันรับเงิน</h3>
        {text("certificateEmailSubject", "หัวเรื่องอีเมล")}
        {text("certificateEmailBody", "เนื้อหาอีเมล", 9, 5000)}
        <h3 className="admin-subhead">ฉบับที่ 2 — ข้อความยืนยัน ส่งจากหน้าต่างหลังยืนยันนำส่งสรรพากร</h3>
        {text("rdEmailSubject", "หัวเรื่องอีเมล")}
        {text("rdEmailBody", "เนื้อหาอีเมล", 8, 5000)}
      </section>
      <div className="admin-sticky-save">
        <Message state={state} />
        <button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกการตั้งค่า"}</button>
      </div>
    </form>
  );
}

/** Show / hide / delete buttons for one student, each confirmed in a modal. */
export type StudentRow = { studentId: number; studentCode: string | null; fullName: string; yearLevel: number | null; program: string | null; isActive: boolean };

function EditStudentModal({ student, programs, open, onClose }: { student: StudentRow; programs: string[]; open: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState(editStudent, null);
  useResultToast(state);
  useEffect(() => { if (state?.status === "success") onClose(); }, [state, onClose]);
  const id = (name: string) => `st-${student.studentId}-${name}`;
  return (
    <Modal open={open} onCancel={onClose} title={`แก้ไขข้อมูล ${student.fullName}`} footer={null} destroyOnHidden width={600} centered>
      <form onSubmit={submitWithoutReset(action)} className="admin-modal-form">
        <input type="hidden" name="studentId" value={student.studentId} />
        <div className="admin-two">
          <div className="admin-field-block"><label className="admin-field" htmlFor={id("code")}>รหัสนิสิต</label><input className="admin-input" id={id("code")} name="studentCode" defaultValue={student.studentCode ?? ""} maxLength={20} pattern="[A-Za-z0-9\-]*" autoComplete="off" /></div>
          <div className="admin-field-block"><label className="admin-field" htmlFor={id("year")}>ชั้นปี</label>
            <select className="admin-input" id={id("year")} name="yearLevel" defaultValue={student.yearLevel ?? ""}>
              <option value="">ไม่ระบุ</option>
              {[1, 2, 3, 4, 5, 6].map((year) => <option key={year} value={year}>ชั้นปีที่ {year}</option>)}
            </select>
          </div>
        </div>
        <div className="admin-field-block"><label className="admin-field" htmlFor={id("name")}>ชื่อ–นามสกุล</label><input className="admin-input" id={id("name")} name="fullName" defaultValue={student.fullName} required minLength={2} maxLength={255} autoComplete="off" /></div>
        <div className="admin-field-block">
          <label className="admin-field" htmlFor={id("program")}>หลักสูตร</label>
          <input className="admin-input" id={id("program")} name="program" defaultValue={student.program ?? ""} maxLength={255} list={id("programs")} autoComplete="off" placeholder="เช่น แพทยศาสตรบัณฑิต" />
          <datalist id={id("programs")}>{programs.map((program) => <option key={program} value={program} />)}</datalist>
        </div>
        <p className="admin-hint">รายการบริจาคที่ผ่านมาจะยังแสดงชื่อเดิมตามที่บันทึกไว้ตอนบริจาค</p>
        <div className="admin-modal-actions">
          <button type="button" className="admin-button admin-button-ghost" onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึก"}</button>
        </div>
      </form>
    </Modal>
  );
}

export function StudentRowActions({ student, programs }: { student: StudentRow; programs: string[] }) {
  const { studentId, fullName, isActive } = student;
  const [editing, setEditing] = useState(false);
  const closeEdit = useCallback(() => setEditing(false), []);
  const { onSubmit, pending } = useConfirmedAction(updateStudent, (submitter) => {
    const op = submitter?.value;
    if (op === "delete") return { title: `ลบ ${fullName}?`, content: "รายชื่อนี้จะถูกลบออกจากระบบ และไม่สามารถกู้คืนได้", okText: "ลบ", danger: true };
    return op === "deactivate"
      ? { title: `ซ่อน ${fullName}?`, content: "ผู้บริจาคจะเลือกนิสิตคนนี้จากฟอร์มไม่ได้จนกว่าจะแสดงอีกครั้ง", okText: "ซ่อน" }
      : { title: `แสดง ${fullName}?`, content: "ผู้บริจาคจะเลือกนิสิตคนนี้จากฟอร์มบริจาคได้", okText: "แสดง" };
  });
  return (
    <div className="admin-row-actions">
      <button type="button" className="admin-button admin-button-small admin-button-ghost" onClick={() => setEditing(true)} aria-label={`แก้ไข ${fullName}`}>แก้ไข</button>
      <form onSubmit={onSubmit} className="admin-row-actions">
        <input type="hidden" name="studentId" value={studentId} />
        <button type="submit" name="op" value={isActive ? "deactivate" : "activate"} disabled={pending} className="admin-button admin-button-small admin-button-ghost" aria-label={`${isActive ? "ซ่อน" : "แสดง"} ${fullName}`}>{isActive ? "ซ่อน" : "แสดง"}</button>
        <button type="submit" name="op" value="delete" disabled={pending} className="admin-button admin-button-small admin-button-ghost admin-danger-text" aria-label={`ลบ ${fullName}`}>ลบ</button>
      </form>
      {/* Outside the row form: events bubble through the modal's portal, so a nested form would also submit this one. */}
      <EditStudentModal student={student} programs={programs} open={editing} onClose={closeEdit} />
    </div>
  );
}
