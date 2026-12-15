"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useConfirmedAction, useResultToast } from "@/app/components/feedback";
import { submitWithoutReset } from "../settings/settings-forms";
import { changeOwnPassword, signOutOtherSessions, updateOwnProfile } from "./actions";

export function ProfileForm({ user }: { user: { fullName: string; email: string; username: string } }) {
  const [state, action, pending] = useActionState(updateOwnProfile, null);
  const [email, setEmail] = useState(user.email);
  useResultToast(state);
  // Compared with the saved email: after saving, the page re-renders with the typed one as the baseline.
  const emailChanged = email.trim().toLowerCase() !== user.email;
  return (
    <form onSubmit={submitWithoutReset(action)} className="admin-panel" aria-labelledby="ac-profile-title">
      <div className="admin-panel-head"><h2 id="ac-profile-title">ข้อมูลบัญชี</h2></div>
      <div className="admin-field-block"><label className="admin-field" htmlFor="ac-fullName">ชื่อ–นามสกุล</label><input className="admin-input" id="ac-fullName" name="fullName" defaultValue={user.fullName} required maxLength={255} autoComplete="name" /></div>
      <div className="admin-two">
        <div className="admin-field-block"><label className="admin-field" htmlFor="ac-email">อีเมล (ใช้เข้าสู่ระบบ)</label><input className="admin-input" id="ac-email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={255} autoComplete="email" /></div>
        <div className="admin-field-block"><label className="admin-field" htmlFor="ac-username">ชื่อผู้ใช้</label><input className="admin-input" id="ac-username" name="username" defaultValue={user.username} required minLength={3} maxLength={100} pattern="[A-Za-z0-9._\-]+" autoComplete="username" /></div>
      </div>
      {emailChanged && (
        <div className="admin-field-block">
          <label className="admin-field" htmlFor="ac-email-password">รหัสผ่านปัจจุบัน (ยืนยันการเปลี่ยนอีเมล)</label>
          <input className="admin-input" id="ac-email-password" name="currentPassword" type="password" required maxLength={256} autoComplete="current-password" />
          <p className="admin-hint">อีเมลใช้เข้าสู่ระบบ ครั้งต่อไปต้องเข้าสู่ระบบด้วยอีเมลใหม่</p>
        </div>
      )}
      <div className="ac-actions"><button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกข้อมูล"}</button></div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changeOwnPassword, null);
  const [mismatch, setMismatch] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useResultToast(state);
  useEffect(() => { if (state?.status === "success") formRef.current?.reset(); }, [state]);
  const submit = submitWithoutReset(action);
  return (
    <form
      ref={formRef}
      className="admin-panel"
      aria-labelledby="ac-password-title"
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        if (data.get("newPassword") !== data.get("confirmPassword")) { event.preventDefault(); setMismatch(true); return; }
        setMismatch(false);
        submit(event);
      }}
    >
      <div className="admin-panel-head"><h2 id="ac-password-title">เปลี่ยนรหัสผ่าน</h2></div>
      <p className="admin-hint">อุปกรณ์อื่นที่เข้าสู่ระบบด้วยบัญชีนี้จะถูกออกจากระบบ ส่วนอุปกรณ์นี้ยังใช้งานต่อได้</p>
      <div className="admin-field-block"><label className="admin-field" htmlFor="ac-current">รหัสผ่านปัจจุบัน</label><input className="admin-input" id="ac-current" name="currentPassword" type="password" required maxLength={256} autoComplete="current-password" /></div>
      <div className="admin-two">
        <div className="admin-field-block"><label className="admin-field" htmlFor="ac-new">รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)</label><input className="admin-input" id="ac-new" name="newPassword" type="password" required minLength={8} maxLength={256} autoComplete="new-password" /></div>
        <div className="admin-field-block"><label className="admin-field" htmlFor="ac-confirm">ยืนยันรหัสผ่านใหม่</label><input className="admin-input" id="ac-confirm" name="confirmPassword" type="password" required minLength={8} maxLength={256} autoComplete="new-password" aria-invalid={mismatch} aria-describedby={mismatch ? "ac-confirm-error" : undefined} /></div>
      </div>
      {mismatch && <p className="admin-form-error" id="ac-confirm-error" role="alert">รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน</p>}
      <div className="ac-actions"><button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังบันทึก…" : "เปลี่ยนรหัสผ่าน"}</button></div>
    </form>
  );
}

export function SignOutOthersButton({ others }: { others: number }) {
  const { onSubmit, pending } = useConfirmedAction(signOutOtherSessions, {
    title: "ออกจากระบบอุปกรณ์อื่นทั้งหมด?",
    content: `อุปกรณ์อื่น ${others.toLocaleString("th-TH")} เครื่องจะต้องเข้าสู่ระบบใหม่ ส่วนอุปกรณ์นี้ยังใช้งานต่อได้`,
    okText: "ออกจากระบบอุปกรณ์อื่น",
    danger: true,
  });
  return (
    <form onSubmit={onSubmit}>
      <button type="submit" className="admin-button admin-button-ghost admin-danger-text" disabled={pending || others === 0}>ออกจากระบบอุปกรณ์อื่น</button>
    </form>
  );
}
