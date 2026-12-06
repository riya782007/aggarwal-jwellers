import { Icon } from "@/components/ui/Icon";
export const dynamic = "force-dynamic";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrder } from "@/lib/supabase/queries";
import { formatPaise } from "@/lib/pricing";
import { PrintButton } from "@/components/admin/PrintButton";
import { ShareDocButton } from "@/components/admin/ShareDocButton";
import { BUSINESS, HSN_JEWELLERY, GST_RATE, gstSplit, gstSplitExclusive, stateCodeFromGstin, stateNameFromCode, bankHasDetails, amountInWords, orderDuePaise, orderGrandPaise } from "@/lib/business";
import { getSession, can } from "@/lib/auth";
import { recordPaymentAction, recordRefundAction, setDocTypeAction, saveOrderNoteAction, setBillTypeAction, setGstModeAction } from "@/app/actions/payments";
import { cancelOrderAction } from "@/app/actions/billing";
import { ConfirmSubmit } from "@/components/admin/ConfirmSubmit";
import { UpiQr } from "@/components/UpiQr";
import { isDeadOrder } from "@/lib/business";
import { EditBillItems } from "@/components/admin/EditBillItems";
import { groupBillLines, OTHER_CATEGORY } from "@/lib/billGroups";
import { Fragment } from "react";

export const metadata = { title: "Invoice" };

/* Owner request (Oct 2026): printed bills were too faint — beige table lines and grey text vanish on
   paper — and, when printed from the Android app, the page edges showed a dark wine frame (the
   app's background colour painted into the empty page margins).
   1. Ink: in print, the bill's table gets dark lines (rows AND columns) and all text prints in
      near-black. Screen look is unchanged.
   2. No frame (app only — <html class="aj-app">, set by lib/nativeBridge): the bill uses a named
      page with ZERO margin, so there is no margin for the app colour to show in; the same white
      space around the bill comes from its own padding, repeated on every sheet. PCs keep the
      normal @page margin. */
const PRINT_DARK = [
  ".print-area{color:#000}",
  // The console's beige page colour must never reach paper (it printed whenever background
  // graphics were on): everything around the bill is plain white.
  "html,body,body>*,main{background:#fff!important}",
  ".print-area tbody tr:not(.bill-group-head){background:transparent!important}",
  ".print-area .text-muted,.print-area .text-ink,.print-area [class*='text-ink/']{color:#111!important}",
  ".print-area .border-sand,.print-area [class*='border-sand']{border-color:#555!important}",
  ".print-area table{border:1px solid #222!important;border-collapse:collapse}",
  ".print-area th,.print-area td{border:1px solid #444!important;color:#000!important}",
  ".print-area thead{background:#e6e6e6!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
  ".print-area tr.bill-group-head{background:#f0f0f0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
  ".print-area td .font-mono{background:transparent!important;border-color:#666!important;color:#000!important}",
  // App print: no page margin → no coloured frame. Padding keeps the same white border on every sheet.
  "html.aj-app #invoice{page:aj-bill;margin:0!important;border-radius:0!important;padding:10mm!important;-webkit-box-decoration-break:clone;box-decoration-break:clone}",
  "html.aj-app #invoice.invoice-dense{padding:6mm!important}",
  "@page aj-bill{margin:0}",
  // Paint the sheet itself white (never the app colour) — but don't print the console's own
  // page backgrounds, so only html/body are "exact"; everything inside goes back to normal.
  "html.aj-app,html.aj-app body{background:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
  "html.aj-app body>*{-webkit-print-color-adjust:economy;print-color-adjust:economy}",
].join("");

export default async function Invoice(
  props: { params: Promise<{ id: string }>; searchParams?: Promise<{ save?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await getOrder(params.id);
  if (!data) notFound();
  const { order } = data;
  // #4/#35: list bill lines in A–Z SKU order so picking/checking is predictable.
  const items = [...data.items].sort((a: any, b: any) => String(a.variant?.sku ?? a.product?.sku ?? "").localeCompare(String(b.variant?.sku ?? b.product?.sku ?? "")));
  // "Merge colours on the bill" (order.merge_variants): collapse a product's colour variants into ONE
  // line — e.g. a necklace sold as 3 blue + 4 yellow + 5 pink prints as a single "Necklace ×12". We
  // group by the parent product, SUM qty + amount, drop the colour, and show the blended unit rate.
  const displayItems: any[] = order.merge_variants
    ? Object.values(items.reduce((acc: Record<string, any>, it: any) => {
        const key = String(it.product?.sku ?? it.product_id ?? it.product?.name ?? it.id);
        const cur = acc[key] ?? { product: it.product, variant: null, qty: 0, line_total: 0, unit_price: 0, unit_mrp: 0 };
        cur.qty += it.qty; cur.line_total += it.line_total;
        acc[key] = cur; return acc;
      }, {} as Record<string, any>)).map((g: any) => ({ ...g, unit_price: g.qty > 0 ? Math.round(g.line_total / g.qty) : g.line_total }))
    : items;
  // Owner request: print the bill CATEGORY-WISE (all earrings together, all necklaces together…),
  // lowest price first inside each category. Only the order changes — every amount stays the same.
  const itemGroups = groupBillLines(displayItems);
  const showGroupHeads = itemGroups.some((grp) => grp.category !== OTHER_CATEGORY);

  const isCash = order.bill_type === "cash";
  const isProforma = order.doc_type === "proforma";
  // GST Officer (billing.gst_only) may view only GST tax invoices — block cash memos. Owner exempt.
  const _gs = getSession();
  if (!_gs.isOwner && can(_gs, "billing.gst_only") && isCash) notFound();
  const total = order.total as number;
  const paid = order.amount_paid ?? 0;
  const buyerStateCode = order.buyer_state || stateCodeFromGstin(order.buyer_gstin);
  // GST TAX INVOICE is EXCLUSIVE by default: the rate is pre-tax and CGST/SGST is added on top,
  // so Grand Total = taxable + GST. The POS collects this tax-inclusive Grand Total (it adds the
  // GST at billing time), so amount paid matches and there is no phantom balance. The owner can
  // still pin a specific bill to inclusive via gst_mode = 'inclusive'.
  const gstMode = (order.gst_mode as "inclusive" | "exclusive" | null | undefined) ?? null;
  const gstExclusive = !isCash && (gstMode ? gstMode === "exclusive" : true);
  const g = gstExclusive ? gstSplitExclusive(total, buyerStateCode) : gstSplit(total, buyerStateCode);
  // Extra charges (Packing/Courier/Adjustment) are folded into the total so GST applies to them;
  // here we split them back out so the bill itemises them. Products portion = total − charges.
  const xPacking = (order.extra_packing as number) || 0;
  const xCourier = (order.extra_courier as number) || 0;
  const xAdjust = (order.extra_adjustment as number) || 0;
  const xCharges = xPacking + xCourier + xAdjust;
  const itemsTotal = total - xCharges;
  const itemsTaxable = (isCash || gstExclusive) ? itemsTotal : Math.round(itemsTotal / (1 + GST_RATE / 100));
  // What the customer actually owes: inclusive total (or pre-tax + GST when exclusive).
  const payable = isCash ? total : gstExclusive ? total + g.tax : total;
  const roundedTotal = Math.round(payable / 100) * 100;
  const roundOff = roundedTotal - payable;
  // Balance due comes from the ONE shared formula (lib/business orderDuePaise): grand total,
  // NET OF RETURNED GOODS, minus paid — so this page, Udhaar and the party ledger always agree.
  const returnAmount = (order.return_amount as number) || 0;
  const balanceDue = orderDuePaise({ total, bill_type: order.bill_type, gst_mode: gstMode, return_amount: returnAmount, amount_paid: paid });
  // Money held BEYOND the grand total (after returns / over-tender) → refund due (0051).
  const refundDue = Math.max(0, paid - orderGrandPaise({ total, bill_type: order.bill_type, gst_mode: gstMode, return_amount: returnAmount }));
  const payStatus = paid <= 0 ? "Unpaid" : balanceDue <= 0 ? "Paid" : "Partial";

  const docTitle = isCash ? "FINAL ESTIMATE" : isProforma ? "PROFORMA INVOICE" : "TAX INVOICE";
  const invNo = order.invoice_no || ((isCash ? "FE-" : "INV-") + String(order.id).slice(0, 8).toUpperCase());
  const date = new Date(order.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const wholesaleBill = order.channel === "wholesale" || /^cash \(w\)$/i.test(String(order.customer_name ?? "").trim());
  const densePrint = wholesaleBill || displayItems.length >= 12;
  const qtyTotal = items.reduce((s: number, it: any) => s + it.qty, 0);
  const session = getSession();
  const PAY_STYLE: Record<string, string> = { Paid: "bg-emerald-mist text-emerald-dark", Partial: "bg-gold/15 text-gold-dark", Unpaid: "bg-rose/10 text-rose" };

  const th = densePrint ? "py-0.5 px-1.5 text-[10px] font-semibold text-ink/70" : "py-2 px-2 text-xs font-semibold text-ink/70";
  const td = densePrint ? "py-0.5 px-1.5 align-top leading-tight" : "py-2 px-2 align-top";

  return (
    <main className="p-4 sm:p-6 bg-cream/40 min-h-screen">
      {/* Print bills on A4 (the owner's sheet) at a readable size — legible without glasses. The
          items table repeats its header on every page and never splits a row, so a long bill flows
          cleanly across sheets. Scoped to this route so the barcode sheet is unaffected. */}
      <style dangerouslySetInnerHTML={{ __html: `@media print{@page{size:A4;margin:${densePrint ? "6mm" : "10mm"}}.print-area{font-size:${densePrint ? "10px" : "12px"}}.print-area .font-display{font-size:${densePrint ? "1.25rem" : "1.5rem"}}.print-area thead{display:table-header-group}.print-area tbody tr{break-inside:avoid}.print-area tr.bill-group-head{break-after:avoid;page-break-after:avoid}${PRINT_DARK}${densePrint ? ".invoice-dense .print-chrome{padding:0!important;margin-bottom:4px!important}.invoice-dense table{font-size:10px}.invoice-dense td,.invoice-dense th{padding:2px 4px!important}" : ""}}` }} />
      <div className="max-w-4xl mx-auto">
        {searchParams?.save === "attention" && <div className="mb-4 rounded-xl border border-rose/40 bg-rose/10 px-4 py-3 text-sm text-rose no-print">This sale was created, but essential invoice data was not saved. Do not collect another payment; have an administrator review this invoice first.</div>}
        {searchParams?.save === "warning" && <div className="mb-4 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold-dark no-print">The sale was saved with an administrative warning. Review the invoice details before filing it.</div>}
        <div className="flex items-center justify-between mb-4 no-print">
          <Link href="/admin/billing" className="text-sm text-emerald nav-link"><Icon g="←" className="inline-block align-middle w-[1em] h-[1em]" />New sale</Link>
          <div className="flex items-center gap-2">
            {/* Share the Final Estimate as a PDF straight to WhatsApp (owner request, Dec 2026). */}
            {isCash && <ShareDocButton targetId="invoice" title={`Final Estimate ${invNo}`} text={`Final Estimate ${invNo}`} phone={order.customer_phone} />}
            <PrintButton />
          </div>
        </div>

        <div className={`print-area bg-white rounded-2xl shadow-card ${densePrint ? "p-3 sm:p-4 text-[11px] invoice-dense" : "p-5 sm:p-8 text-[13px]"}`} id="invoice">
          {/* Title bar */}
          <div className="text-center pb-3 mb-3 border-b-2 border-ink/80 relative">
            <p className="text-[15px] font-bold tracking-wide text-ink">{docTitle}</p>
            {!isCash && !isProforma && <p className="text-[10px] text-muted">(Original for Recipient)</p>}
            {isProforma && <p className="text-[10px] text-muted">Not a tax invoice — for quotation/advance only.</p>}
            <span className={`absolute right-0 top-0 text-[11px] px-2 py-0.5 rounded-full ${PAY_STYLE[payStatus]}`}>{payStatus}</span>
          </div>

          {/* A CASH MEMO shows NO business identity (owner's request). To fit more product rows on the
              page, its bill-meta and customer sit SIDE-BY-SIDE in one tight row (no font change) —
              instead of two stacked full-width panels. The GST invoice keeps its full seller layout. */}
          {isCash ? (
            <div className={`grid grid-cols-2 border border-sand rounded-lg overflow-hidden text-xs ${densePrint ? "print-chrome" : ""}`}>
              <div className={`${densePrint ? "p-1.5" : "p-2.5"} space-y-0.5 border-r border-sand`}>
                <div className="flex justify-between gap-2"><span className="text-muted">Invoice No.</span><span className="font-medium text-ink">{invNo}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted">Date</span><span className="text-ink">{date}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted">Payment mode</span><span className="text-ink">{String(order.payment_mode || "—").toUpperCase()}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted">Channel</span><span className="text-ink capitalize">{order.channel}</span></div>
              </div>
              <div className="p-2.5">
                <span className="text-[10px] uppercase tracking-wide text-muted">Customer</span>
                <p className="text-ink font-medium leading-tight">{order.customer_name || "Walk-in customer"}</p>
                {order.buyer_address && <p className="text-muted">{order.buyer_address}</p>}
                {order.customer_phone && <p className="text-muted">Ph: {order.customer_phone}</p>}
              </div>
            </div>
          ) : (
          <>
          {/* Seller + meta — GST invoice keeps the full mandatory seller identity. */}
          <div className="grid sm:grid-cols-2 gap-4 border border-sand rounded-lg overflow-hidden">
            <div className="p-4 border-b sm:border-b-0 sm:border-r border-sand">
              <p className="font-display text-2xl text-ink leading-none">{BUSINESS.brand}</p>
              <p className="text-xs text-muted mt-0.5">{BUSINESS.legalName}</p>
              <p className="text-xs text-muted mt-1">{BUSINESS.address}</p>
              <p className="text-xs text-ink mt-1"><b>GSTIN:</b> {BUSINESS.gstin}</p>
              <p className="text-xs text-muted"><b>PAN:</b> {BUSINESS.pan}{BUSINESS.tin ? <> · <b>TIN:</b> {BUSINESS.tin}</> : null} · State: {BUSINESS.stateName} ({BUSINESS.stateCode})</p>
              <p className="text-xs text-muted">{BUSINESS.phone} · {BUSINESS.email}</p>
            </div>
            <div className="p-4 text-xs space-y-1">
              <div className="flex justify-between"><span className="text-muted">Invoice No.</span><span className="font-medium text-ink">{invNo}</span></div>
              <div className="flex justify-between"><span className="text-muted">Date</span><span className="text-ink">{date}</span></div>
              <div className="flex justify-between"><span className="text-muted">Payment mode</span><span className="text-ink">{String(order.payment_mode || "—").toUpperCase()}</span></div>
              <div className="flex justify-between"><span className="text-muted">Channel</span><span className="text-ink capitalize">{order.channel}</span></div>
              <div className="flex justify-between"><span className="text-muted">Place of supply</span><span className="text-ink">{stateNameFromCode(buyerStateCode || BUSINESS.stateCode)} ({buyerStateCode || BUSINESS.stateCode})</span></div>
            </div>
          </div>

          {/* Buyer */}
          <div className="border border-t-0 border-sand rounded-b-lg p-4 -mt-px">
            <p className="text-[10px] uppercase tracking-wide text-muted mb-1">Bill to / Buyer</p>
            <p className="text-ink font-medium">{order.customer_name || "Walk-in customer"}</p>
            {order.buyer_address && <p className="text-muted text-xs">{order.buyer_address}</p>}
            {order.customer_phone && <p className="text-muted text-xs">Ph: {order.customer_phone}</p>}
            {order.buyer_gstin && <p className="text-xs text-ink mt-0.5"><b>GSTIN:</b> {order.buyer_gstin}</p>}
          </div>
          </>
          )}

          {/* Items */}
          <table className={`w-full ${densePrint ? "mt-2" : "mt-4"} border border-sand`}>
            <thead className="bg-cream border-b border-sand">
              <tr className="text-left">
                <th className={th}>#</th>
                <th className={th}>Description</th>
                {!isCash && <th className={`${th} text-center`}>HSN</th>}
                <th className={`${th} text-right`}>Qty</th>
                <th className={`${th} text-right`}>Rate</th>
                {!isCash && <th className={`${th} text-right`}>Disc</th>}
                <th className={`${th} text-right`}>{isCash ? "Amount" : "Taxable Value"}</th>
              </tr>
            </thead>
            <tbody>
              {itemGroups.map((grp, gi) => {
                const startNo = itemGroups.slice(0, gi).reduce((n, x) => n + x.items.length, 0);
                const grpQty = grp.items.reduce((s: number, it: any) => s + it.qty, 0);
                return (
                <Fragment key={grp.category}>
                {showGroupHeads && (
                  <tr className="bill-group-head bg-cream/70 border-b border-sand">
                    <td colSpan={isCash ? 5 : 7} className={`${td} font-semibold text-ink uppercase tracking-wide`}>
                      {grp.category} <span className="font-normal normal-case tracking-normal text-muted">· Qty {grpQty}</span>
                    </td>
                  </tr>
                )}
                {grp.items.map((it: any, j: number) => {
                const i = startNo + j;
                const lineTaxable = (isCash || gstExclusive) ? it.line_total : Math.round(it.line_total / (1 + GST_RATE / 100));
                const unit = (isCash || gstExclusive) ? it.unit_price : Math.round(it.unit_price / (1 + GST_RATE / 100));
                // Original (pre-discount) rate for the Rate column; Amount stays the discounted net.
                const origRaw = it.unit_mrp && it.unit_mrp > it.unit_price ? it.unit_mrp : it.unit_price;
                const origUnit = (isCash || gstExclusive) ? origRaw : Math.round(origRaw / (1 + GST_RATE / 100));
                const discPct = origUnit > unit ? Math.round((1 - unit / origUnit) * 100) : 0;
                return (
                  <tr key={i} className="border-b border-sand/60">
                    <td className={`${td} text-muted`}>{i + 1}</td>
                    <td className={`${td} text-ink`}>{it.product?.name}{it.variant?.color ? ` – ${it.variant.color}` : ""} <span className={`font-mono font-semibold text-ink bg-cream border border-sand rounded px-1 py-0.5 whitespace-nowrap ${densePrint ? "text-[9px]" : "text-[11px]"}`}>{it.variant?.sku ?? it.product?.sku}</span></td>
                    {!isCash && <td className={`${td} text-center text-muted`}>{HSN_JEWELLERY}</td>}
                    <td className={`${td} text-right`}>{it.qty}{it.product?.unit && it.product.unit !== "pc" ? <span className="text-[10px] text-muted"> {it.product.unit}</span> : null}</td>
                    {isCash ? (
                      <td className={`${td} text-right`}>{formatPaise(unit)}</td>
                    ) : (<>
                      <td className={`${td} text-right ${discPct > 0 ? "text-muted line-through" : ""}`}>{formatPaise(origUnit)}</td>
                      <td className={`${td} text-right ${discPct > 0 ? "text-emerald-dark" : "text-muted"}`}>{discPct > 0 ? `${discPct}%` : "—"}</td>
                    </>)}
                    <td className={`${td} text-right`}>{formatPaise(lineTaxable)}</td>
                  </tr>
                );
                })}
                </Fragment>
                );
              })}
              <tr className="bg-cream/50 font-medium">
                <td className={td}></td><td className={`${td} text-ink`}>Total</td>{!isCash && <td className={td}></td>}
                <td className={`${td} text-right`}>{qtyTotal}</td>
                <td className={td}></td>{!isCash && <td className={td}></td>}
                <td className={`${td} text-right`}>{formatPaise(itemsTaxable)}</td>
              </tr>
            </tbody>
          </table>

          {/* Totals + words */}
          <div className="grid sm:grid-cols-2 gap-4 mt-4">
            <div className="text-xs">
              <p className="text-muted mb-1">Amount in words</p>
              <p className="text-ink font-medium">{amountInWords(roundedTotal)}</p>
              {!isCash && bankHasDetails() && (
                <div className="mt-4">
                  <p className="text-muted mb-1">Bank details</p>
                  <p className="text-ink">{BUSINESS.bank.name} · A/C {BUSINESS.bank.account}</p>
                  <p className="text-ink">{[BUSINESS.bank.ifsc && `IFSC ${BUSINESS.bank.ifsc}`, BUSINESS.bank.branch].filter(Boolean).join(" · ")}</p>
                </div>
              )}
            </div>
            <div className="text-sm space-y-1">
              <div className="flex justify-between text-muted"><span>{isCash ? "Sub-total" : "Taxable value (goods)"}</span><span>{formatPaise(itemsTaxable)}</span></div>
              {xPacking > 0 && <div className="flex justify-between text-muted"><span>Packing</span><span>{formatPaise(xPacking)}</span></div>}
              {xCourier > 0 && <div className="flex justify-between text-muted"><span>Courier</span><span>{formatPaise(xCourier)}</span></div>}
              {xAdjust !== 0 && <div className="flex justify-between text-muted"><span>Adjustment</span><span>{formatPaise(xAdjust)}</span></div>}
              {!isCash && xCharges !== 0 && <div className="flex justify-between text-muted font-medium border-t border-sand/40 pt-1"><span>Taxable value</span><span>{formatPaise(g.taxable)}</span></div>}
              {!isCash && !g.interState && <>
                <div className="flex justify-between text-muted"><span>CGST @{GST_RATE / 2}%</span><span>{formatPaise(g.cgst)}</span></div>
                <div className="flex justify-between text-muted"><span>SGST @{GST_RATE / 2}%</span><span>{formatPaise(g.sgst)}</span></div>
              </>}
              {!isCash && g.interState && <div className="flex justify-between text-muted"><span>IGST @{GST_RATE}%</span><span>{formatPaise(g.igst)}</span></div>}
              {roundOff !== 0 && <div className="flex justify-between text-muted"><span>Round off</span><span>{formatPaise(roundOff)}</span></div>}
              <div className="flex justify-between font-semibold text-ink border-t border-sand pt-2 text-base"><span>Grand Total</span><span>{formatPaise(roundedTotal)}</span></div>
              <div className="flex justify-between text-emerald-dark"><span>Amount paid</span><span>{formatPaise(paid)}</span></div>
              {(order.pay_cash > 0 || order.pay_bank > 0) && (order.pay_cash > 0 && order.pay_bank > 0) && (
                <div className="flex justify-between text-[11px] text-muted"><span>— Cash {formatPaise(order.pay_cash)} · UPI/Bank {formatPaise(order.pay_bank)}</span><span /></div>
              )}
              {returnAmount > 0 && <div className="flex justify-between text-muted"><span>Less: goods returned</span><span>− {formatPaise(returnAmount)}</span></div>}
              {balanceDue > 0 && <div className="flex justify-between font-semibold text-rose"><span>Balance due</span><span>{formatPaise(balanceDue)}</span></div>}
            </div>
          </div>

          {/* HSN-wise tax summary (GST Rule 46) */}
          {!isCash && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-[11px] border border-sand">
                <thead className="bg-cream text-muted">
                  <tr>
                    <th className="p-2 text-left">HSN/SAC</th>
                    <th className="p-2 text-right">Taxable Value</th>
                    {!g.interState ? (<>
                      <th className="p-2 text-right">CGST&nbsp;Rate</th><th className="p-2 text-right">CGST&nbsp;Amt</th>
                      <th className="p-2 text-right">SGST&nbsp;Rate</th><th className="p-2 text-right">SGST&nbsp;Amt</th>
                    </>) : (<>
                      <th className="p-2 text-right">IGST&nbsp;Rate</th><th className="p-2 text-right">IGST&nbsp;Amt</th>
                    </>)}
                    <th className="p-2 text-right">Total&nbsp;Tax</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-sand">
                    <td className="p-2">{HSN_JEWELLERY}</td>
                    <td className="p-2 text-right">{formatPaise(g.taxable)}</td>
                    {!g.interState ? (<>
                      <td className="p-2 text-right">{GST_RATE / 2}%</td><td className="p-2 text-right">{formatPaise(g.cgst)}</td>
                      <td className="p-2 text-right">{GST_RATE / 2}%</td><td className="p-2 text-right">{formatPaise(g.sgst)}</td>
                    </>) : (<>
                      <td className="p-2 text-right">{GST_RATE}%</td><td className="p-2 text-right">{formatPaise(g.igst)}</td>
                    </>)}
                    <td className="p-2 text-right">{formatPaise(g.tax)}</td>
                  </tr>
                  <tr className="border-t border-sand bg-cream/50 font-medium">
                    <td className="p-2 text-ink">Total</td>
                    <td className="p-2 text-right">{formatPaise(g.taxable)}</td>
                    {!g.interState ? (<>
                      <td className="p-2"></td><td className="p-2 text-right">{formatPaise(g.cgst)}</td>
                      <td className="p-2"></td><td className="p-2 text-right">{formatPaise(g.sgst)}</td>
                    </>) : (<>
                      <td className="p-2"></td><td className="p-2 text-right">{formatPaise(g.igst)}</td>
                    </>)}
                    <td className="p-2 text-right">{formatPaise(g.tax)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-[11px] text-muted mt-1">Tax Amount (in words): {amountInWords(g.tax)}</p>
            </div>
          )}

          {/* Terms + signature — business identity, so HIDDEN on a cash memo. GST invoices keep it. */}
          {!isCash && (
          <div className="grid sm:grid-cols-2 gap-4 mt-6 pt-4 border-t border-sand">
            <div className="text-[11px] text-muted">
              <p className="font-medium text-ink/70 mb-1">Terms &amp; conditions</p>
              <ol className="list-decimal ml-4 space-y-0.5">
                {BUSINESS.terms.map((t, i) => <li key={i}>{t}</li>)}
              </ol>
            </div>
            <div className="text-right text-xs flex flex-col justify-end">
              <p className="text-muted">For <b className="text-ink">{BUSINESS.legalName}</b></p>
              <div className="h-12" />
              <p className="text-ink border-t border-sand pt-1 inline-block ml-auto">Authorised Signatory</p>
            </div>
          </div>
          )}

          {/* Cash memo footer — matches the shop's counter bill: thank-you + fixed no-return terms. */}
          {isCash && (
            <div className="text-center mt-6 pt-3 border-t-2 border-ink/70">
              <p className="font-bold tracking-widest text-ink text-sm">THANK YOU &middot; VISIT AGAIN</p>
              <p className="text-xs font-semibold text-ink/80 mt-1 uppercase tracking-wide">No Return &middot; No Exchange &middot; No Guarantee</p>
            </div>
          )}

          {!isCash && <p className="text-center text-[10px] text-muted mt-4">This is a computer-generated {docTitle.toLowerCase()} and does not require a physical signature.</p>}
        </div>

        {/* Admin controls (never printed) */}
        {(can(session, "billing.sell") || can(session, "billing.gst")) && (
          <div className="no-print grid sm:grid-cols-2 gap-4 mt-5">
            {/* Edit a saved Final Estimate (owner request): add / remove / change items without
                cancelling. Cash bills only, not cancelled, no sales return yet (docs/0081). */}
            {can(session, "billing.sell") && isCash && !isDeadOrder(order.status) && returnAmount === 0 && items.every((it: any) => it.id) && (
              <EditBillItems
                orderId={order.id}
                lines={items.map((it: any) => ({
                  itemId: String(it.id),
                  sku: String(it.variant?.sku ?? it.product?.sku ?? ""),
                  name: `${it.product?.name ?? "Item"}${it.variant?.color ? ` – ${it.variant.color}` : ""}`,
                  qty: Number(it.qty),
                  rate: Number(it.unit_price),
                }))}
                extrasPaise={xCharges}
                paidPaise={paid}
                totalPaise={total}
                wholesale={wholesaleBill}
              />
            )}
            {can(session, "billing.sell") && (
              <div className="bg-white rounded-2xl p-5 shadow-card sm:col-span-2">
                <h2 className="font-medium text-ink mb-1">Internal note <span className="text-xs text-muted font-normal">· staff only, never printed</span></h2>
                <form action={saveOrderNoteAction} className="flex flex-col sm:flex-row gap-2 mt-2">
                  <input type="hidden" name="order_id" value={order.id} />
                  <textarea name="admin_note" rows={2} defaultValue={order.admin_note ?? ""} placeholder="e.g. balance to be collected on delivery; discount given verbally; replacement piece pending…" className="flex-1 rounded-xl border border-sand px-3 py-2 text-sm outline-none focus:border-emerald" />
                  <button className="btn-primary px-4 py-2 text-sm font-medium self-start">Save note</button>
                </form>
              </div>
            )}
            {can(session, "billing.sell") && balanceDue > 0 && (
              <div className="bg-white rounded-2xl p-5 shadow-card">
                <h2 className="font-medium text-ink mb-1">Record a payment</h2>
                <p className="text-xs text-muted mb-3">Balance due {formatPaise(balanceDue)}. Log an advance or part-payment.</p>
                {/* Scan-to-pay the exact balance (0048; shows only when BUSINESS_UPI_VPA is set) */}
                <div className="mb-3"><UpiQr amountPaise={balanceDue} note={`Bill ${invNo}`} /></div>
                <form action={recordPaymentAction} className="flex items-center gap-2 flex-wrap">
                  <input type="hidden" name="order_id" value={order.id} />
                  <span className="text-muted">₹</span>
                  <input name="amount" type="number" min={1} placeholder={String(Math.round(balanceDue / 100))} className="rounded-xl border border-sand px-3 py-2 text-sm w-28 outline-none focus:border-emerald" />
                  <select name="mode" className="rounded-xl border border-sand px-3 py-2 text-sm outline-none focus:border-emerald" title="How was it paid?">
                    <option value="cash">Cash</option>
                    <option value="bank">Bank</option>
                    <option value="upi">UPI</option>
                  </select>
                  <button className="btn-primary px-4 py-2 text-sm font-medium">Record</button>
                </form>
              </div>
            )}
            {can(session, "billing.refund") && refundDue > 0 && !isDeadOrder(order.status) && (
              <div className="bg-white rounded-2xl p-5 shadow-card border border-gold/40">
                <h2 className="font-medium text-ink mb-1">Refund due <span className="text-gold-dark">{formatPaise(refundDue)}</span></h2>
                <p className="text-xs text-muted mb-3">This bill holds more money than its grand total (returned goods / over-collection). Record the money you hand back so the cash book stays true.</p>
                <form action={recordRefundAction} className="flex items-center gap-2 flex-wrap">
                  <input type="hidden" name="order_id" value={order.id} />
                  <span className="text-muted">₹</span>
                  <input name="amount" type="number" min={1} max={Math.ceil(refundDue / 100)} placeholder={String(Math.round(refundDue / 100))} className="rounded-xl border border-sand px-3 py-2 text-sm w-28 outline-none focus:border-emerald" />
                  <select name="mode" className="rounded-xl border border-sand px-3 py-2 text-sm outline-none focus:border-emerald">
                    <option value="cash">Cash</option>
                    <option value="bank">Bank / UPI</option>
                  </select>
                  <ConfirmSubmit message="Record this refund? amount_paid and the cash/bank book will come down." className="px-4 py-2 rounded-full bg-gold text-ink text-sm font-medium hover:bg-gold-dark"><Icon g="↩" className="inline-block align-middle w-[1em] h-[1em]" />Record refund</ConfirmSubmit>
                </form>
              </div>
            )}
            {isDeadOrder(order.status) && (
              <div className="bg-rose/10 rounded-2xl p-5 text-rose text-sm font-medium"><Icon g="⊘" className="inline-block align-middle w-[1em] h-[1em]" />This bill is {order.status}— it no longer counts in stock, revenue, Udhaar or the cash book.</div>
            )}
            {can(session, "billing.refund") && !isDeadOrder(order.status) && (
              <div className="bg-white rounded-2xl p-5 shadow-card border border-rose/20">
                <h2 className="font-medium text-ink mb-1">Cancel this bill</h2>
                <p className="text-xs text-muted mb-3">Puts every piece back in stock (net of returns), reverses the sale and any money received in the day-book, and removes it from revenue, Udhaar and the cash book.</p>
                <form action={cancelOrderAction} className="flex items-center gap-2 flex-wrap">
                  <input type="hidden" name="order_id" value={order.id} />
                  <input name="reason" placeholder="Reason (optional)" className="rounded-xl border border-sand px-3 py-2 text-sm flex-1 min-w-[160px] outline-none focus:border-emerald" />
                  <ConfirmSubmit message="Cancel this whole bill? Stock is restored and any recorded payment is reversed. This cannot be undone." className="px-4 py-2 rounded-full bg-rose/10 text-rose text-sm font-medium hover:bg-rose/20"><Icon g="⊘" className="inline-block align-middle w-[1em] h-[1em]" />Cancel bill</ConfirmSubmit>
                </form>
              </div>
            )}
            {can(session, "billing.gst") && (
              <div className="bg-white rounded-2xl p-5 shadow-card">
                <h2 className="font-medium text-ink mb-1">Bill type</h2>
                <p className="text-xs text-muted mb-3">Currently a <b>{isCash ? "Final Estimate" : "GST Tax Invoice"}</b>. Customer changed their mind? Switch it.</p>
                <form action={setBillTypeAction}>
                  <input type="hidden" name="order_id" value={order.id} />
                  <input type="hidden" name="bill_type" value={isCash ? "gst" : "cash"} />
                  <button className="px-4 py-2 rounded-full bg-ink/5 text-ink text-sm hover:bg-ink/10">{isCash ? "Convert to GST Tax Invoice →" : "Convert to Final Estimate →"}</button>
                </form>
                {isCash && !order.buyer_gstin && <p className="text-[11px] text-gold-dark mt-2">Tip: add the buyer's GSTIN for a complete B2B tax invoice.</p>}
              </div>
            )}
            {can(session, "billing.gst") && !isCash && (
              <div className="bg-white rounded-2xl p-5 shadow-card">
                <h2 className="font-medium text-ink mb-1">GST on this invoice</h2>
                <p className="text-xs text-muted mb-3">
                  Showing GST <b>{gstExclusive ? "added on top (exclusive)" : "included in the rate (inclusive)"}</b>
                  {gstMode ? " · pinned" : " · auto by channel"}. A tax invoice is usually GST-exclusive — the rate is pre-tax and CGST/SGST is added on top.
                </p>
                <div className="flex flex-wrap gap-2">
                  <form action={setGstModeAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="gst_mode" value="exclusive" />
                    <button className={`px-3 py-1.5 rounded-full text-sm ${gstExclusive ? "bg-emerald text-white" : "bg-ink/5 text-ink hover:bg-ink/10"}`}>GST extra (exclusive)</button>
                  </form>
                  <form action={setGstModeAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="gst_mode" value="inclusive" />
                    <button className={`px-3 py-1.5 rounded-full text-sm ${!gstExclusive ? "bg-emerald text-white" : "bg-ink/5 text-ink hover:bg-ink/10"}`}>GST included</button>
                  </form>
                  {gstMode && (
                    <form action={setGstModeAction}>
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="gst_mode" value="auto" />
                      <button className="px-3 py-1.5 rounded-full text-sm text-muted hover:text-ink">Reset to auto</button>
                    </form>
                  )}
                </div>
                <p className="text-[11px] text-muted mt-2">Exclusive adds {GST_RATE}% on top of the rate; the grand total changes accordingly.</p>
              </div>
            )}
            {can(session, "billing.gst") && !isCash && (
              <div className="bg-white rounded-2xl p-5 shadow-card">
                <h2 className="font-medium text-ink mb-1">Document type</h2>
                <p className="text-xs text-muted mb-3">Currently a <b>{isProforma ? "Proforma" : "Tax Invoice"}</b>. {isProforma ? "Finalise to issue a numbered tax invoice." : ""}</p>
                <form action={setDocTypeAction}>
                  <input type="hidden" name="order_id" value={order.id} />
                  <input type="hidden" name="doc_type" value={isProforma ? "invoice" : "proforma"} />
                  <button className="px-4 py-2 rounded-full bg-ink/5 text-ink text-sm hover:bg-ink/10">{isProforma ? "Finalise as Tax Invoice →" : "Mark as Proforma"}</button>
                </form>
              </div>
            )}
            {/* #39: nudge the customer for feedback on WhatsApp */}
            {can(session, "billing.sell") && order.customer_phone && (
              <div className="bg-white rounded-2xl p-5 shadow-card">
                <h2 className="font-medium text-ink mb-1">Ask for feedback</h2>
                <p className="text-xs text-muted mb-3">Nudge {order.customer_name || "the customer"} on WhatsApp to rate their experience.</p>
                <a href={`https://wa.me/91${String(order.customer_phone).replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(`Thank you for shopping with ${BUSINESS.brand}! We'd love your feedback: ${(process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "")}/feedback?ref=${invNo}`)}`} target="_blank" rel="noreferrer" className="inline-block px-4 py-2 rounded-full bg-[#25D366] text-white text-sm font-medium">Request on WhatsApp <Icon g="→" className="inline-block align-middle w-[1em] h-[1em]" /></a>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
