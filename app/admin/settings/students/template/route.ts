import { getCurrentStaff } from "@/lib/auth";
import { studentTemplate } from "@/lib/student-import";

/** Sample .xlsx for the student import (admin only, like the rest of settings). */
export async function GET() {
  const staff = await getCurrentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  if (staff.role !== "ADMIN") return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(await studentTemplate()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="student-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent("ตัวอย่างรายชื่อนิสิต.xlsx")}`,
      "Cache-Control": "no-store",
    },
  });
}
