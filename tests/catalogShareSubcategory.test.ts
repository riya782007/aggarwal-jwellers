import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));

const calls: string[] = [];
let subRows: any[] = [];
let mapRows: any[] = [];
function q(table: string) {
  const b: any = {};
  for (const m of ["select", "or", "eq", "in", "order", "range", "ilike", "limit", "neq", "not", "is"])
    b[m] = (...a: any[]) => { calls.push(`${table}.${m}(${a.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(",")})`); return b; };
  b.maybeSingle = () => Promise.resolve({ data: table === "categories" ? { id: "NECK" } : null, error: null });
  b.single = b.maybeSingle;
  b.then = (res: any, rej: any) => Promise.resolve(
    table === "subcategories" ? { data: subRows } :
    table === "product_subcategory_map" ? { data: mapRows } : { data: [], error: null }).then(res, rej);
  return b;
}
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: () => ({ from: q }) }));

async function run(opts: any) {
  const { getCatalogProducts } = await import("@/lib/supabase/queries");
  calls.length = 0;
  await getCatalogProducts(opts);
  return calls;
}

describe("shared catalogue (/catalog) sub-category filter", () => {
  it("looks the sub-category up INSIDE the chosen category", async () => {
    subRows = [{ id: "S1" }]; mapRows = [];
    const c = await run({ category: "necklace", subcategory: "choker" });
    expect(c).toContain("subcategories.eq(category_id,NECK)");
  });
  it("matches the product's own sub-category OR its extra links", async () => {
    subRows = [{ id: "S1" }]; mapRows = [{ product_id: "P1" }, { product_id: "P2" }, { product_id: "P1" }];
    const c = await run({ category: "necklace", subcategory: "choker" });
    expect(c).toContain("products.or(subcategory_id.eq.S1,id.in.(P1,P2))");
  });
  it("products tagged only by their own sub-category are still found", async () => {
    subRows = [{ id: "S1" }]; mapRows = [];
    const c = await run({ category: "necklace", subcategory: "choker" });
    expect(c).toContain("products.or(subcategory_id.eq.S1)");
  });
  it("an unknown sub-category returns nothing instead of the whole category", async () => {
    subRows = []; mapRows = [];
    const c = await run({ category: "necklace", subcategory: "nope" });
    expect(c).toContain("products.or(id.eq.00000000-0000-0000-0000-000000000000)");
  });
  it("'all' adds no sub-category filter", async () => {
    const c = await run({ category: "necklace", subcategory: "all" });
    expect(c.some((x) => x.startsWith("subcategories."))).toBe(false);
  });
});
