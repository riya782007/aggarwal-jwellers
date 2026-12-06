export const dynamic = "force-dynamic";
import { getLabelItems, getBoxGroups } from "@/lib/supabase/queries";
import { BarcodeSheet } from "@/components/admin/BarcodeSheet";
import { BoxQrMaker } from "@/components/admin/BoxQrMaker";
import { restoreArchivedBoxQrsForPosAction } from "@/app/actions/groups";

export const metadata = { title: "Owner Console · QR & Barcode Labels" };

export default async function Barcodes(props: { searchParams: Promise<{ sku?: string; skus?: string }> }) {
  const searchParams = await props.searchParams;
  // Recovery for the old archive-on-print flow, which broke POS scanning of stickers already on
  // physical boxes. Flips them back to active so POS works again. It no longer hides them from
  // this list — that, plus migration 0078's bulk update, is what emptied the page with no way back.
  try { await restoreArchivedBoxQrsForPosAction(); } catch { /* non-fatal */ }

  // Products AND every colour/size variant — each with its own SKU + price (Pillar 11).
  const [list, boxGroups] = await Promise.all([getLabelItems(), getBoxGroups()]);
  // Deep-link from "Add Inventory / Purchase → Print labels": pre-queue these SKUs (and their
  // variants) to print. `?sku=` is a single item; `?skus=a,b,c` is a whole purchase bill.
  const initialSkus = [
    ...((searchParams?.sku ?? "").trim() ? [String(searchParams.sku).trim()] : []),
    ...((searchParams?.skus ?? "").split(",")),
  ].map((s) => s.trim()).filter(Boolean);
  return (
    // pb-28: the page must be able to scroll clear of anything that floats over the bottom of the
    // viewport — the host's "Powered by Netlify" badge sits bottom-right, exactly where the Print
    // button used to land, and staff read that as "the print option is gone". Same padding the
    // Add Inventory and Bulk Add screens already carry, for the same reason.
    <main className="p-4 sm:p-6 pb-28 bg-cream/40 min-h-screen">
      <div className="no-print">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-display text-4xl text-ink mb-1">QR & Barcode Labels</h1>
          <a href="/admin/printer" className="text-sm text-emerald underline underline-offset-2">Bluetooth printer setup</a>
        </div>
        <p className="text-sm text-muted mb-6">Generate scannable <b>QR</b> labels (default — phone cameras and 2D scanners read them, and they survive smudging) or classic Code-128 barcodes for any product or colour variant. Search a SKU and print a sheet for your tag gun or label printer. The number of labels for each item is <b>pre-filled from its current stock</b> — just print. You can still edit any count if you need more or fewer. <b>Printing never removes a box row</b> — reprint any time. Rows leave the list only when you press Delete, and Restore brings them back; printed stickers always stay valid at POS.</p>
      </div>
      <BoxQrMaker products={list.map((p) => ({ sku: p.sku, name: p.name, qty: p.qty }))} groups={boxGroups} />
      <BarcodeSheet products={list} initialSkus={initialSkus} />
    </main>
  );
}
