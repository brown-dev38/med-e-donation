import type { NextRequest } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { getCurrentStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { studentWorkbook } from "@/lib/student-export";
import { NO_PROGRAM } from "../programs";

/** The student list as Excel (admin only). ?program= limits it to one program, as the tabs on the page do. */
export async function GET(request: NextRequest) {
  const staff = await getCurrentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  if (staff.role !== "ADMIN") return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });

  const program = request.nextUrl.searchParams.get("program")?.slice(0, 255) || "";
  const where: Prisma.ScholarshipStudentWhereInput = program ? { program: program === NO_PROGRAM ? null : program } : {};
  const students = await prisma.scholarshipStudent.findMany({
    where,
    orderBy: [{ program: { sort: "asc", nulls: "last" } }, { studentCode: { sort: "asc", nulls: "last" } }, { fullName: "asc" }],
    select: { studentCode: true, fullName: true, yearLevel: true, program: true, isActive: true, createdAt: true },
  });
  const label = !program ? "ทุกหลักสูตร" : program === NO_PROGRAM ? "ยังไม่ระบุหลักสูตร" : program;
  const file = await studentWorkbook(students, `รายชื่อนิสิตผู้รับทุน (${label})`);
  await prisma.auditLog.create({
    data: { userId: staff.userId, action: "EXPORT_STUDENTS", targetTable: "scholarship_students", targetId: "bulk", details: { program: label, records: students.length } },
  });

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thaiName = `รายชื่อนิสิตผู้รับทุน-${program ? label.replace(/[\\/:*?"<>|]/g, "-") + "-" : ""}${day}.xlsx`;
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="students-${day}.xlsx"; filename*=UTF-8''${encodeURIComponent(thaiName)}`,
      "Cache-Control": "no-store",
    },
  });
}
