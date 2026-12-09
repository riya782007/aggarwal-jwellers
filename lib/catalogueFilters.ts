/**
 * lib/catalogueFilters.ts — remember Admin → Catalogue filters (owner request, Dec 2026):
 * "once we apply filters they should stay until we clear them ourselves". Staff filter, open a product
 * to edit, come back via "← Catalogue" — and the search / category / sub-category / status / sort / page
 * used to reset. The last filters are kept in a cookie on that device and restored whenever Catalogue is
 * opened without any; "Clear" forgets them. Pure helpers here (unit-tested).
 */
export const CATALOGUE_FILTER_COOKIE = "aj_cat_filters";
const KEYS = ["q", "category", "subcategory", "status", "sort", "page"] as const;

/** Only known filter keys with short, sane values; "all"/empty dropped. "" when nothing is set. */
export function cleanCatalogueFilters(input: string | Record<string, string | string[] | undefined> | null | undefined): string {
  const src = typeof input === "string" ? new URLSearchParams(input.replace(/^\?/, "")) : null;
  const out = new URLSearchParams();
  for (const k of KEYS) {
    let v = src ? src.get(k) : (input as any)?.[k];
    if (Array.isArray(v)) v = v[0];
    v = typeof v === "string" ? v.trim().slice(0, 120) : "";
    if (!v || v === "all") continue;
    if (k === "page" && !/^\d{1,4}$/.test(v)) continue;
    if (k === "page" && v === "1") continue;
    out.set(k, v);
  }
  return out.toString();
}
