"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

const DELAY_MS = 300;

/**
 * Searches as you type: updates ?q= after a short pause with a client-side navigation, so the
 * table refreshes in place (no page reload) and the input keeps focus. Other filters are kept.
 */
export default function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function apply(next: string) {
    window.clearTimeout(timer.current);
    const params = new URLSearchParams(searchParams.toString());
    const q = next.trim().slice(0, 100);
    if (q) params.set("q", q); else params.delete("q");
    params.delete("page");
    params.delete("deleted");
    if ((searchParams.get("q") ?? "") === q) return;
    const query = params.toString();
    startTransition(() => router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false }));
  }

  function change(next: string) {
    setValue(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => apply(next), DELAY_MS);
  }

  return (
    <form className="admin-search sb-search" role="search" onSubmit={(event) => { event.preventDefault(); apply(value); }}>
      <label htmlFor="q" className="admin-sr-only">ค้นหา</label>
      <input id="q" name="q" type="search" value={value} onChange={(event) => change(event.target.value)} placeholder="พิมพ์เพื่อค้นหาเลขอ้างอิง, เลขใบอนุโมทนาบัตร, ชื่อผู้บริจาค หรืออีเมล" maxLength={100} autoComplete="off" />
      <span className="sb-status" role="status" aria-live="polite">{pending ? "กำลังค้นหา…" : ""}</span>
      {value && <button type="button" className="sb-clear" onClick={() => { setValue(""); apply(""); }}>ล้าง</button>}
    </form>
  );
}
