"use client";
import { useState } from "react";
import { shareElementAsPdf } from "@/lib/docShare";

/** "Share PDF" next to Print on estimates / final estimates — sends the document itself (owner request). */
export function ShareDocButton({ targetId, title, text, phone }: { targetId: string; title: string; text: string; phone?: string | null }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  async function go() {
    const el = document.getElementById(targetId);
    if (!el || busy) return;
    setBusy(true); setNote("");
    try {
      const r = await shareElementAsPdf(el, { title, text, phone });
      if (r === "downloaded") setNote("PDF downloaded — attach it in the WhatsApp chat that opened.");
    } catch {
      setNote("Couldn't make the PDF. Use Download / Print instead.");
    } finally { setBusy(false); }
  }
  return (
    <span className="no-print inline-flex flex-col items-end">
      <button onClick={go} disabled={busy} className="px-5 py-2.5 rounded-full bg-[#25D366] text-white text-sm font-medium hover:opacity-90 disabled:opacity-60">
        {busy ? "Preparing PDF…" : "Share PDF (WhatsApp)"}
      </button>
      {note && <span className="text-[11px] text-muted mt-1 max-w-[240px] text-right">{note}</span>}
    </span>
  );
}
