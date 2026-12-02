/**
 * lib/docShare.ts — turn an on-screen bill / estimate into a PDF and SHARE it (owner request, Dec 2026):
 * staff used to Download, then find the file, then attach it in WhatsApp. Now one tap:
 *   • Aggarwal Android app → saved to Downloads/Aggarwal + Android share sheet (WhatsApp …)
 *   • phone / PC browser that can share files → the system share sheet
 *   • anything else → the PDF downloads and the customer's WhatsApp chat opens to attach it.
 * The PDF libraries load only when Share is tapped, so pages stay as light as before.
 */
import { isNativeApp } from "@/lib/nativeBridge";

/** A4 PDF of the element (hides .no-print parts, as printing does). Long bills flow onto more pages. */
export async function elementToPdf(el: HTMLElement): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const SCALE = 2;
  // Row bottoms (in canvas px) measured in the laid-out clone, so a page never cuts through a row.
  let cuts: number[] = [];
  const canvas = await html2canvas(el, {
    scale: SCALE, backgroundColor: "#ffffff", useCORS: true, logging: false,
    windowWidth: 1024, // desktop layout even on a phone, so the PDF looks like the printed bill
    ignoreElements: (n) => n instanceof HTMLElement && n.classList.contains("no-print"),
    onclone: (doc) => {
      const c = doc.getElementById(el.id);
      if (c) {
        c.style.boxShadow = "none"; c.style.borderRadius = "0";
        const top = c.getBoundingClientRect().top;
        cuts = Array.from(c.querySelectorAll("tr, p, h1, h2, h3"))
          .map((n) => Math.round((n.getBoundingClientRect().bottom - top) * SCALE))
          .filter((v) => v > 0).sort((a, b) => a - b);
      }
    },
  });
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const pageW = 210, pageH = 297, margin = 8;
  const w = pageW - margin * 2;
  const pxPerMm = canvas.width / w;
  const sliceH = Math.floor((pageH - margin * 2) * pxPerMm);
  for (let y = 0, page = 0; y < canvas.height; page++) {
    let h = Math.min(sliceH, canvas.height - y);
    if (y + h < canvas.height) {
      // Break at the last row that fits, unless that would leave the page less than half full.
      const fit = cuts.filter((c) => c > y + sliceH / 2 && c <= y + sliceH).pop();
      if (fit) h = fit - y;
    }
    const part = document.createElement("canvas");
    part.width = canvas.width; part.height = h;
    const ctx = part.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, part.width, h);
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (page > 0) pdf.addPage();
    pdf.addImage(part.toDataURL("image/jpeg", 0.9), "JPEG", margin, margin, w, h / pxPerMm);
    y += h;
  }
  return pdf.output("blob");
}

function toBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** wa.me link for an Indian mobile number (last 10 digits), or the plain WhatsApp share link. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  const d = String(phone ?? "").replace(/\D/g, "").slice(-10);
  return `https://wa.me/${d.length === 10 ? `91${d}` : ""}?text=${encodeURIComponent(text)}`;
}

/** Safe PDF file name, e.g. "Estimate EST-0F3AD390.pdf". */
export function pdfName(title: string): string {
  return `${title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "document"}.pdf`;
}

export type ShareResult = "app" | "shared" | "downloaded" | "cancelled";

export async function shareElementAsPdf(el: HTMLElement, o: { title: string; text: string; phone?: string | null }): Promise<ShareResult> {
  const blob = await elementToPdf(el);
  const name = pdfName(o.title);
  if (isNativeApp()) {
    const p = (window as any).Capacitor?.Plugins?.AjPrinter;
    if (p?.saveFile) { await p.saveFile({ name, mime: "application/pdf", data: await toBase64(blob), share: true }); return "app"; }
  }
  const file = new File([blob], name, { type: "application/pdf" });
  const nav: any = navigator;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: o.title, text: o.text }); return "shared"; }
    catch (e: any) { if (e?.name === "AbortError") return "cancelled"; /* fall through to download */ }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  window.open(whatsappLink(o.phone, `${o.text}\n(PDF attached: ${name})`), "_blank");
  return "downloaded";
}
