"use client";

import { Modal } from "antd";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** /admin/donations/<id> — the URL this modal belongs to. */
const DETAIL_PATH = /^\/admin\/donations\/[^/]+$/;

/**
 * Modal shell for the intercepted detail route. Whether it is open comes from the URL, not from local
 * state: with Cache Components, Next.js keeps a visited route's state, so a remembered "closed" flag
 * would leave the modal shut the next time a donation is opened (only the URL would change).
 * Closing goes back in history, which returns to the list with its tab, filters and page intact.
 */
export default function DetailModal({ children }: { children: ReactNode }) {
  const router = useRouter();
  const open = DETAIL_PATH.test(usePathname());
  return (
    <Modal
      open={open}
      onCancel={() => router.back()}
      title="รายละเอียดรายการบริจาค"
      footer={null}
      width={1120}
      centered
      className="dm-modal"
      destroyOnHidden
    >
      {children}
    </Modal>
  );
}
