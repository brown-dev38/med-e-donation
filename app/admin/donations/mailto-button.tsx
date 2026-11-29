"use client";

import { App } from "antd";
import { useTransition } from "react";
import { triggerDownload } from "@/app/components/download";
import { useConfirm } from "@/app/components/feedback";
import { confirmManualEmail, getEmailDraft } from "./actions";

/**
 * Opens the donor email in the staff member's own mail program (mailto:), as an alternative to the
 * server sending it. mailto: cannot attach files and long links may be cut by some mail programs, so:
 * the certificate PDF is downloaded to attach by hand, and the full text is also copied to the clipboard.
 * Afterwards staff confirm it was sent, which records it like an SMTP send.
 */
export default function MailtoButton({ donationId, kind, className = "admin-button admin-button-small admin-button-ghost", onSent }: { donationId: string; kind: "certificate" | "rd"; className?: string; onSent?: () => void }) {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const draft = await getEmailDraft(donationId, kind);
      if ("error" in draft) {
        message.error(draft.error);
        return;
      }
      await navigator.clipboard?.writeText(`${draft.subject}\n\n${draft.body}`).catch(() => {});
      if (draft.attachmentName) triggerDownload(`/admin/certificates/${donationId}?download=1`);
      const link = `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body.replace(/\r?\n/g, "\r\n"))}`;
      window.location.href = link;

      const sent = await confirm({
        title: "ส่งอีเมลจากโปรแกรมอีเมลแล้วหรือยัง?",
        content: (
          <div className="mt-note">
            <p>เปิดอีเมลถึง <strong>{draft.to}</strong> ในโปรแกรมอีเมลของเครื่องแล้ว</p>
            {draft.attachmentName && <p>แนบไฟล์ <strong>{draft.attachmentName}</strong> ที่เพิ่งดาวน์โหลดก่อนกดส่ง</p>}
            <p>ถ้าเนื้อหาไม่ครบ กด Ctrl+V ในเนื้อหาอีเมล (คัดลอกข้อความไว้ให้แล้ว)</p>
            <p>เมื่อส่งเสร็จ กด “ส่งแล้ว” เพื่อบันทึกสถานะ</p>
          </div>
        ),
        okText: "ส่งแล้ว",
        cancelText: "ยังไม่ได้ส่ง",
      });
      if (!sent) return;
      const formData = new FormData();
      formData.set("donationId", donationId);
      formData.set("kind", kind);
      const result = await confirmManualEmail(null, formData);
      if (result?.status === "success") {
        message.success(result.message);
        onSent?.();
      } else if (result) message.error(result.message);
    });
  }

  return <button type="button" className={className} onClick={open} disabled={pending}>{pending ? "กำลังเปิด…" : "เปิดในโปรแกรมอีเมล"}</button>;
}
