"use client";

import { useEffect, useState } from "react";
import type { ReceiptKind } from "@/lib/chain";

const labels: Record<ReceiptKind, string> = { tip: "A patron just tipped", arrival: "A patron arrived" };

export function Overlay({ id }: { id: string }) {
  const [event, setEvent] = useState<ReceiptKind>();
  useEffect(() => {
    let active = true;
    let cursor: number | undefined;
    let pending = false;
    let clear: ReturnType<typeof setTimeout>;
    async function poll() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(`/api/overlay/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!response.ok) return;
        const { events } = await response.json() as { events: ReceiptKind[] };
        if (!active) return;
        cursor ??= Math.max(0, events.length - 1);
        if (cursor > events.length) cursor = 0;
        if (cursor < events.length) {
          const next = events[cursor++];
          setEvent(next);
          clearTimeout(clear);
          clear = setTimeout(() => setEvent(undefined), 3800);
        }
      } catch {
        // An empty frame is safe while the relay reconnects.
      } finally {
        pending = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 1800);
    return () => { active = false; clearInterval(timer); clearTimeout(clear); };
  }, [id]);

  return <main className="overlay"><div role="status" aria-live="polite" className={event ? "overlay-message" : ""}>
    {event && <><span className="mark" aria-hidden="true" />{labels[event]}</>}
  </div></main>;
}
