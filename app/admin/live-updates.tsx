"use client";

import { App } from "antd";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

const INTERVAL_MS = 15_000;

/**
 * Keeps open admin pages current without a manual reload: polls a tiny version endpoint and, when the
 * data changed, re-renders the server components in place (client state such as an open modal is kept).
 */
export default function LiveUpdates() {
  const router = useRouter();
  const { message } = App.useApp();

  useEffect(() => {
    let last: { version: string; pending: number } | null = null;
    let stopped = false;
    let inFlight = false;

    async function check() {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const response = await fetch("/admin/updates", { cache: "no-store", headers: { accept: "application/json" } });
        if (response.status === 401) { stopped = true; return; } // signed out: the next navigation goes to /login
        if (!response.ok) return;
        const next = (await response.json()) as { version: string; pending: number };
        if (last && next.version !== last.version) {
          if (next.pending > last.pending) message.info(`มีรายการบริจาคใหม่รอตรวจสลิป ${next.pending - last.pending} รายการ`);
          startTransition(() => router.refresh());
        }
        last = next;
      } catch {
        // offline or server restarting: try again on the next tick
      } finally {
        inFlight = false;
      }
    }

    void check();
    const timer = window.setInterval(check, INTERVAL_MS);
    const onVisible = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, message]);

  return null;
}
