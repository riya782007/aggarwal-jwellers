import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getSession: () => ({ authed: true }) }));

const cat = { name: "Earrings", slug: "earrings" };
const TABLES: Record<string, any[]> = {
  products: [
    { id: "p1", sku: "ARJE.CUFF1-IHN", name: "KASHMIRI EARCUFFS", qty: 3, status: "published", thumbnail_path: null, category: cat },
    { id: "p2", sku: "ARJE.RINGHNU", name: "HERITAGE EARRINGS", qty: 1, status: "published", thumbnail_path: null, category: cat },
    { id: "p3", sku: "ARJE.COVER", name: "WITH COVER", qty: 1, status: "published", thumbnail_path: "https://cdn/x/cover.jpg", category: cat },
    { id: "p4", sku: "ARJE.NOPHOTO", name: "NO PHOTO", qty: 1, status: "draft", thumbnail_path: null, category: cat },
  ],
  variants: [
    { sku: "ARJE.RINGHNU-RED", color: "Red", qty: 1, product_id: "p2", image_paths: ["https://cdn/v/red.jpg"], product: null },
  ],
  product_images: [
    { product_id: "p1", path: "https://cdn/g/cuff-2.jpg", sort: 2 },
    { product_id: "p1", path: "https://cdn/g/cuff-1.jpg", sort: 1 },
    { product_id: "p4", path: "products/not-a-url.jpg", sort: 1 },
  ],
};
TABLES.variants[0].product = TABLES.products[1];

function q(table: string) {
  let rows = [...TABLES[table]];
  const b: any = {
    select: () => b,
    or: () => b, ilike: () => b, limit: () => b,
    order: (col: string, o?: { ascending?: boolean }) => { rows.sort((a, z) => (a[col] > z[col] ? 1 : -1) * (o?.ascending === false ? -1 : 1)); return b; },
    in: (col: string, vals: string[]) => { rows = rows.filter((r) => vals.includes(r[col])); return b; },
    then: (res: any, rej: any) => Promise.resolve({ data: rows }).then(res, rej),
  };
  return b;
}
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: () => ({ from: q }) }));

describe("catalogue search suggestions show a photo", () => {
  it("falls back to the gallery, then a colour's photo; keeps a cover; leaves truly photo-less items blank", async () => {
    const { GET } = await import("@/app/api/admin/catalogue-suggest/route");
    const res = await GET(new Request("http://x/api/admin/catalogue-suggest?q=ARJ"));
    const { hits } = await res.json();
    const img = (sku: string) => hits.find((h: any) => (h.variantSku || h.sku) === sku)?.image;
    expect(img("ARJE.CUFF1-IHN")).toBe("https://cdn/g/cuff-1.jpg");   // first gallery photo
    expect(img("ARJE.RINGHNU")).toBe("https://cdn/v/red.jpg");         // a colour's photo
    expect(img("ARJE.RINGHNU-RED")).toBe("https://cdn/v/red.jpg");     // colour suggestion: its own photo
    expect(img("ARJE.COVER")).toBe("https://cdn/x/cover.jpg");         // cover unchanged
    expect(img("ARJE.NOPHOTO")).toBeNull();                            // no usable photo → placeholder
  });
});
