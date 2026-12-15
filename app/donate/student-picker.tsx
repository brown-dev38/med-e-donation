"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

export type StudentChoice = { fullName: string; studentCode: string | null; yearLevel: number | null; program: string | null };

const MAX_SHOWN = 60;
const NO_PROGRAM = "ไม่ระบุหลักสูตร";

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const details = (student: StudentChoice) =>
  [student.studentCode && `รหัส ${student.studentCode}`, student.yearLevel && `ชั้นปีที่ ${student.yearLevel}`, student.program].filter(Boolean).join(" · ");

/**
 * Searchable list of scholarship students (ARIA combobox). Donors type part of a name, a student
 * code or a program, then pick one; only a picked name counts, as the server accepts listed names only.
 * Results are grouped by program and show code, year and program.
 */
export default function StudentPicker({ id, students, value, onChange, invalid, describedBy }: {
  id: string; students: StudentChoice[]; value: string; onChange: (fullName: string) => void; invalid?: boolean; describedBy?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = students.find((student) => student.fullName === value) ?? null;

  const indexed = useMemo(() => students.map((student) => ({
    student,
    text: normalize([student.fullName, student.studentCode, student.program, student.yearLevel && `ปี ${student.yearLevel} ชั้นปีที่ ${student.yearLevel}`].filter(Boolean).join(" ")),
  })), [students]);

  // Every typed word must appear somewhere (name, code, program or year). A picked name shows the whole list.
  const words = selected && query === selected.fullName ? [] : normalize(query).split(" ").filter(Boolean);
  const matches = indexed.filter((entry) => words.every((word) => entry.text.includes(word))).map((entry) => entry.student);
  const shown = matches.slice(0, MAX_SHOWN);
  const grouped = students.some((student) => student.program);
  // Keep program groups together, in the order the programs first appear.
  const order = [...new Set(shown.map((student) => student.program ?? NO_PROGRAM))];
  const ordered = grouped ? order.flatMap((program) => shown.filter((student) => (student.program ?? NO_PROGRAM) === program)) : shown;
  const activeIndex = Math.min(active, Math.max(ordered.length - 1, 0));

  function pick(student: StudentChoice) {
    onChange(student.fullName);
    setQuery(student.fullName);
    setOpen(false);
  }

  function type(text: string) {
    setQuery(text);
    setOpen(true);
    setActive(0);
    if (value) onChange(""); // typing again cancels the previous pick
  }

  function move(step: number) {
    setOpen(true);
    const next = (activeIndex + step + ordered.length) % Math.max(ordered.length, 1);
    setActive(next);
    listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") { event.preventDefault(); move(open ? 1 : 0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Enter" && open && ordered[activeIndex]) { event.preventDefault(); pick(ordered[activeIndex]); }
    else if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); }
  }

  return (
    <div className={`sp ${open ? "is-open" : ""}`}>
      <div className="sp-input">
        <svg className="sp-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          id={id}
          data-field={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && ordered[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          value={query}
          placeholder="พิมพ์ชื่อ หรือรหัสนิสิต เพื่อค้นหา"
          autoComplete="off"
          onChange={(event) => type(event.target.value)}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => { setOpen(false); if (selected) setQuery(selected.fullName); }}
          onKeyDown={onKeyDown}
        />
        {query && <button type="button" className="sp-clear" aria-label="ล้างการเลือกนิสิต" onMouseDown={(event) => event.preventDefault()} onClick={() => type("")}>×</button>}
      </div>
      {open && (
        <ul className="sp-list" id={listId} role="listbox" ref={listRef} aria-label="รายชื่อนิสิตผู้รับทุน">
          {ordered.length === 0 && <li className="sp-empty" role="presentation">ไม่พบนิสิตที่ตรงกับ “{query.trim()}”</li>}
          {ordered.map((student, index) => {
            const program = student.program ?? NO_PROGRAM;
            const header = grouped && (index === 0 || (ordered[index - 1].program ?? NO_PROGRAM) !== program) ? program : null;
            return [
              header && <li key={`h-${program}`} className="sp-group" role="presentation">{header}</li>,
              <li
                key={student.fullName}
                id={`${listId}-${index}`}
                data-index={index}
                role="option"
                aria-selected={student.fullName === value}
                className={`sp-option ${index === activeIndex ? "is-active" : ""}`}
                onMouseDown={(event) => event.preventDefault()} // keep focus in the input
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(student)}
              >
                <strong>{student.fullName}</strong>
                {details(student) && <span>{details(student)}</span>}
              </li>,
            ];
          })}
          {matches.length > shown.length && <li className="sp-more" role="presentation">แสดง {shown.length} จาก {matches.length} คน พิมพ์เพิ่มเพื่อค้นหาให้แคบลง</li>}
        </ul>
      )}
      {selected && !open && (
        <p className="sp-selected" role="status">
          <span aria-hidden="true">✓</span> เลือก <strong>{selected.fullName}</strong>{details(selected) && <> · {details(selected)}</>}
        </p>
      )}
    </div>
  );
}
