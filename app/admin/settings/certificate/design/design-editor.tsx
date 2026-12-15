"use client";

import { App } from "antd";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { COLOR_FIELDS, contrast, DEFAULT_CERTIFICATE_DESIGN, DESIGN_PRESETS, FRAME_STYLES, MAX_BACKGROUND_BYTES, type CertificateDesign, type FrameStyle } from "@/lib/certificate-design";
import { saveCertificateDesign } from "../../actions";
import CertificatePreview, { type PreviewContent } from "./certificate-preview";

const COLOR_NAMES = Object.keys(COLOR_FIELDS) as (keyof typeof COLOR_FIELDS)[];
type Picked = { url: string; name: string; lowResolution: boolean };

export default function DesignEditor({ saved, savedBackground, content }: { saved: CertificateDesign; savedBackground: string | null; content: PreviewContent }) {
  const { message } = App.useApp();
  const [design, setDesign] = useState(saved);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [removed, setRemoved] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const background = picked?.url ?? (removed ? null : savedBackground);
  const set = (changes: Partial<CertificateDesign>) => setDesign((current) => ({ ...current, ...changes }));

  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);

  function clearFile() {
    if (fileRef.current) fileRef.current.value = "";
    setPicked(null);
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return setPicked(null);
    if (file.size > MAX_BACKGROUND_BYTES) {
      message.error("ภาพพื้นหลังต้องไม่เกิน 3 MB");
      return clearFile();
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      setPicked({ url, name: file.name, lowResolution: image.naturalWidth < 1600 });
      setRemoved(false);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      message.error("เปิดภาพนี้ไม่ได้ กรุณาใช้ไฟล์ PNG หรือ JPG");
      clearFile();
    };
    image.src = url;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.formTarget === "_blank") return; // "เปิดเป็น PDF" posts the form to a new tab
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await saveCertificateDesign(null, formData).catch(() => ({ status: "error" as const, message: "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" }));
      if (result?.status === "success") {
        message.success(result.message);
        startTransition(() => {
          clearFile();
          setRemoved(false);
        });
      } else if (result) message.error(result.message);
    });
  }

  const hardToRead = ([["สีหลัก", design.primaryColor], ["สีข้อความ", design.textColor]] as const).filter(([, color]) => contrast(color, design.paperColor) < 4.5).map(([label]) => label);

  return (
    <form onSubmit={submit} className="cd-layout">
      <div className="cd-controls">
        <section className="admin-panel">
          <div className="admin-panel-head"><h2>ชุดสี</h2></div>
          <div className="cd-presets">
            {DESIGN_PRESETS.map((preset) => {
              const active = COLOR_NAMES.every((name) => design[name] === preset.colors[name]);
              return (
                <button key={preset.name} type="button" className="cd-preset" aria-pressed={active} onClick={() => set(preset.colors)}>
                  <span className="cd-swatches" aria-hidden="true">{COLOR_NAMES.map((name) => <i key={name} style={{ background: preset.colors[name] }} />)}</span>
                  {preset.name}
                </button>
              );
            })}
          </div>
          <div className="cd-colors">
            {COLOR_NAMES.map((name) => (
              <label key={name} className="cd-color">
                <input type="color" name={name} value={design[name]} onChange={(event) => set({ [name]: event.target.value })} />
                <span>{COLOR_FIELDS[name]}<small>{design[name]}</small></span>
              </label>
            ))}
          </div>
          {hardToRead.length > 0 && <p className="admin-hint admin-hint-warn" role="status">{hardToRead.join("และ")}ใกล้เคียงกับสีพื้นเกินไป อาจอ่านยาก</p>}
        </section>

        <section className="admin-panel">
          <div className="admin-panel-head"><h2>ภาพพื้นหลัง</h2></div>
          <label className="admin-field" htmlFor="cd-background">PNG หรือ JPG แนวนอน ไม่เกิน 3 MB แนะนำ 2000 × 1414 พิกเซล (A4)</label>
          <input ref={fileRef} id="cd-background" className="cd-file" name="background" type="file" accept="image/png,image/jpeg" onChange={pick} />
          {picked?.lowResolution && <p className="admin-hint admin-hint-warn" role="status">ภาพกว้างไม่ถึง 1600 พิกเซล เมื่อพิมพ์อาจไม่คมชัด</p>}
          {removed && <input type="hidden" name="removeBackground" value="on" />}
          <input type="hidden" name="backgroundOpacity" value={design.backgroundOpacity} />
          {background && (
            <>
              <label className="admin-field" htmlFor="cd-opacity">ความเข้มของภาพ {design.backgroundOpacity}%</label>
              <input id="cd-opacity" className="cd-range" type="range" min={5} max={100} step={5} value={design.backgroundOpacity} onChange={(event) => set({ backgroundOpacity: Number(event.target.value) })} />
              <button type="button" className="admin-button admin-button-small admin-button-ghost" onClick={() => { if (picked) clearFile(); else setRemoved(true); }}>{picked ? "ยกเลิกภาพที่เลือก" : "ลบภาพพื้นหลัง"}</button>
            </>
          )}
        </section>

        <section className="admin-panel">
          <div className="admin-panel-head"><h2>กรอบและตรา</h2></div>
          <fieldset className="cd-frames">
            <legend className="admin-sr-only">รูปแบบกรอบ</legend>
            {(Object.keys(FRAME_STYLES) as FrameStyle[]).map((key) => (
              <label key={key}><input type="radio" name="frameStyle" value={key} checked={design.frameStyle === key} onChange={() => set({ frameStyle: key })} /> {FRAME_STYLES[key]}</label>
            ))}
          </fieldset>
          <label className="admin-check"><input type="checkbox" name="showLogo" checked={design.showLogo} onChange={(event) => set({ showLogo: event.target.checked })} /> แสดงตราคณะแพทยศาสตร์</label>
          <p className="admin-hint">ถ้าภาพพื้นหลังมีกรอบหรือตราอยู่แล้ว ให้ปิดส่วนนี้เพื่อไม่ให้ซ้อนกัน</p>
        </section>
      </div>

      <div className="cd-preview">
        <CertificatePreview design={design} background={background} content={content} />
        <div className="cd-actions">
          <button type="button" className="admin-button admin-button-ghost" onClick={() => setDesign(DEFAULT_CERTIFICATE_DESIGN)} disabled={pending}>ใช้ค่าเริ่มต้น</button>
          <button type="submit" className="admin-button admin-button-ghost" formAction="/admin/settings/certificate/preview" formMethod="post" formEncType="multipart/form-data" formTarget="_blank">เปิดเป็น PDF</button>
          <button type="submit" className="admin-button" disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกแบบ"}</button>
        </div>
        <p className="admin-hint">ข้อมูลผู้บริจาคเป็นตัวอย่าง แก้ข้อความและลายเซ็นได้ที่หน้าใบอนุโมทนาบัตรและอีเมล</p>
      </div>
    </form>
  );
}
