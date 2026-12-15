import type { ReactNode } from "react";

/** The donation list plus a `modal` slot: detail links clicked inside the app open there (see @modal/(.)[id]). */
export default function DonationsLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
