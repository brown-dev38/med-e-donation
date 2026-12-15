import type { Metadata } from "next";
import { Suspense } from "react";
import DonationDetail from "./donation-detail";

export const metadata: Metadata = { title: "รายละเอียดรายการบริจาค | MED e-Donation" };
export const instant = false;

async function Content({ params }: { params: PageProps<"/admin/donations/[id]">["params"] }) {
  const { id } = await params;
  return <DonationDetail id={id} variant="page" />;
}

/** Full page: a direct link or a refresh. Clicks from the list open the same content in a modal instead. */
export default function DonationDetailPage(props: PageProps<"/admin/donations/[id]">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลดรายการ…</main>}>
      <Content params={props.params} />
    </Suspense>
  );
}
