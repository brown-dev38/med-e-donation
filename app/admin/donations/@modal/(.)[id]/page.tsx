import { Suspense } from "react";
import DonationDetail from "../../[id]/donation-detail";
import DetailModal from "../../detail-modal";

// Not validated for instant navigation, like the other admin pages: access may redirect to /login.
export const instant = false;

async function Content({ params }: { params: PageProps<"/admin/donations/[id]">["params"] }) {
  const { id } = await params;
  // Workaround: in `next dev` the intercepted segment's param arrives as "(.)(.)…<uuid>" (the prefix
  // repeats after each recompile), which failed the UUID check and showed a 404. Production builds
  // pass the plain id; stripping the marker keeps both working.
  return <DonationDetail id={id.replace(/^(?:\(\.\))+/, "")} variant="modal" />;
}

/** Intercepts /admin/donations/[id] when opened from inside the app and shows it in a modal over the list. */
export default function DonationDetailModal(props: PageProps<"/admin/donations/[id]">) {
  return (
    <DetailModal>
      <Suspense fallback={<p className="dm-loading" role="status">กำลังโหลดรายการ…</p>}>
        <Content params={props.params} />
      </Suspense>
    </DetailModal>
  );
}
