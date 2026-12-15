import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { clampPage, Pagination } from "../../pagination";
import { AddStudentsForm, StudentRowActions } from "../settings-forms";
import { StudentImportPanel } from "../student-import";
import { NO_PROGRAM } from "./programs";

export const metadata: Metadata = { title: "รายชื่อนิสิต | MED e-Donation" };
export const instant = false;

const PAGE_SIZE = 20;


async function StudentSettings({ searchParams }: { searchParams: PageProps<"/admin/settings/students">["searchParams"] }) {
  await requireAdmin(); // each page checks the session itself; the layout does not re-render on navigation
  const params = await searchParams;
  const [groups, total, activeTotal] = await Promise.all([
    prisma.scholarshipStudent.groupBy({ by: ["program"], _count: { _all: true }, orderBy: { program: "asc" } }),
    prisma.scholarshipStudent.count(),
    prisma.scholarshipStudent.count({ where: { isActive: true } }),
  ]);
  const programs = groups.flatMap((group) => (group.program ? [group.program] : []));
  const noProgram = groups.find((group) => !group.program)?._count._all ?? 0;
  // Only a program that exists is a valid filter; anything else shows everyone.
  const selected = typeof params.program === "string" && (params.program === NO_PROGRAM ? noProgram > 0 : programs.includes(params.program)) ? params.program : "";
  const where: Prisma.ScholarshipStudentWhereInput = selected ? { program: selected === NO_PROGRAM ? null : selected } : {};
  const matching = selected ? await prisma.scholarshipStudent.count({ where }) : total;
  const page = clampPage(params.page, matching, PAGE_SIZE);
  const students = await prisma.scholarshipStudent.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { program: { sort: "asc", nulls: "last" } }, { studentCode: { sort: "asc", nulls: "last" } }, { fullName: "asc" }, { studentId: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: { studentId: true, studentCode: true, fullName: true, yearLevel: true, program: true, isActive: true },
  });
  const tabHref = (program: string, target = 1) => {
    const query = new URLSearchParams({ ...(program && { program }), ...(target > 1 && { page: String(target) }) }).toString();
    return `/admin/settings/students${query ? `?${query}` : ""}`;
  };

  return (
    <main className="admin-main">
      <p className="admin-eyebrow">SETTINGS</p>
      <div className="admin-welcome"><div><h1>รายชื่อนิสิตผู้รับทุน</h1><p>เมื่อมีรายชื่อที่เปิดใช้งาน ทุนแบบระบุชื่อนิสิตจะให้ผู้บริจาคเลือกจากรายการนี้ (แยกตามหลักสูตร) ถ้าไม่มีรายชื่อ ผู้บริจาคจะพิมพ์ชื่อเอง</p></div></div>
      <div className="admin-settings-stack">
        <div className="st-add-grid">
          <StudentImportPanel />
          <AddStudentsForm />
        </div>
        <section className="admin-panel">
          <div className="admin-panel-head st-list-head">
            <h2>รายชื่อทั้งหมด</h2>
            <span className="admin-hint">แสดงบนฟอร์ม {activeTotal.toLocaleString("th-TH")} / {total.toLocaleString("th-TH")} คน</span>
            {total > 0 && (
              <a className="admin-button admin-button-small admin-button-ghost st-export" href={`/admin/settings/students/export${selected ? `?program=${encodeURIComponent(selected)}` : ""}`} download>
                ส่งออก Excel{selected ? ` (${selected === NO_PROGRAM ? "ยังไม่ระบุหลักสูตร" : selected} · ${matching.toLocaleString("th-TH")} คน)` : ` (${total.toLocaleString("th-TH")} คน)`}
              </a>
            )}
          </div>
          {total > 0 && (programs.length > 0 || noProgram > 0) && (
            <nav className="admin-tabs st-program-tabs" aria-label="แยกตามหลักสูตร">
              <Link href={tabHref("")} aria-current={!selected ? "page" : undefined}>ทุกหลักสูตร<span>{total.toLocaleString("th-TH")}</span></Link>
              {groups.filter((group) => group.program).map((group) => (
                <Link key={group.program} href={tabHref(group.program!)} aria-current={selected === group.program ? "page" : undefined}>{group.program}<span>{group._count._all.toLocaleString("th-TH")}</span></Link>
              ))}
              {noProgram > 0 && programs.length > 0 && <Link href={tabHref(NO_PROGRAM)} aria-current={selected === NO_PROGRAM ? "page" : undefined}>ยังไม่ระบุหลักสูตร<span>{noProgram.toLocaleString("th-TH")}</span></Link>}
            </nav>
          )}
          {total === 0 ? <p className="admin-empty">ยังไม่มีรายชื่อ ผู้บริจาคจะพิมพ์ชื่อนิสิตเอง</p> : (
            <div className="admin-table-wrap">
              <table className="admin-table st-table">
                <thead><tr><th scope="col">รหัสนิสิต</th><th scope="col">ชื่อ–นามสกุล</th><th scope="col">ชั้นปี</th><th scope="col">หลักสูตร</th><th scope="col">สถานะ</th><th scope="col"><span className="admin-sr-only">จัดการ</span></th></tr></thead>
                <tbody>
                  {students.map((student) => (
                    <tr key={student.studentId}>
                      <td className="admin-mono">{student.studentCode ?? <span className="admin-muted">—</span>}</td>
                      <td>{student.fullName}</td>
                      <td>{student.yearLevel ?? <span className="admin-muted">—</span>}</td>
                      <td>{student.program ?? <span className="admin-muted">ยังไม่ระบุ</span>}</td>
                      <td>{student.isActive ? <span className="admin-status admin-status-completed_rd">แสดงบนฟอร์ม</span> : <span className="admin-status admin-status-rejected">ซ่อน</span>}</td>
                      <td><StudentRowActions student={student} programs={programs} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {matching > 0 && <Pagination page={page} total={matching} size={PAGE_SIZE} scroll={false} href={(target) => tabHref(selected, target)} />}
        </section>
      </div>
    </main>
  );
}

export default function StudentsPage(props: PageProps<"/admin/settings/students">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลด…</main>}><StudentSettings searchParams={props.searchParams} /></Suspense>
  );
}
