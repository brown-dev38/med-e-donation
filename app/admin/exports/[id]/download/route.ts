import type { NextRequest } from "next/server";
import { getCurrentStaff } from "@/lib/auth";
import { buildExportWorkbook, loadExportBatch } from "@/lib/edonation-export";
import { buildExportPdf } from "@/lib/edonation-export-pdf";
import { prisma } from "@/lib/prisma";

const TYPES = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" } as const;

// A saved export batch as Excel (default) or PDF (?format=pdf). The file contains full 13-digit
// tax IDs: staff session required, every download audited (PDPA).
export async function GET(request: NextRequest, ctx: RouteContext<"/admin/exports/[id]/download">) {
  const admin = await getCurrentStaff();
  if (!admin) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  const batchId = Number((await ctx.params).id);
  if (!Number.isInteger(batchId) || batchId < 1) return new Response("Not found", { status: 404 });
  const format = request.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";

  let file;
  try {
    const batch = await loadExportBatch(batchId);
    if (!batch) return new Response("Not found", { status: 404 });
    file = { ...(format === "pdf" ? await buildExportPdf(batch) : await buildExportWorkbook(batch)), batch: batch.batch, unreadable: batch.unreadable };
  } catch (error) {
    console.error("Export file build failed", error instanceof Error ? error.message : "unknown error");
    return new Response("Could not build the file", { status: 500 });
  }

  await prisma.auditLog.create({
    data: {
      userId: admin.userId, action: format === "pdf" ? "DOWNLOAD_PDF_EDONATION" : "DOWNLOAD_EXCEL_EDONATION", targetTable: "edonation_export_batches", targetId: String(batchId),
      details: { batchNo: file.batch.batchNo, records: file.batch.totalRecords, ...(file.unreadable > 0 && { unreadableTaxIds: file.unreadable }) },
      ipAddress: (request.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null,
    },
  });
  return new Response(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Unreadable-Tax-Ids": String(file.unreadable), // the list page warns staff about these
      "X-Content-Type-Options": "nosniff",
    },
  });
}
