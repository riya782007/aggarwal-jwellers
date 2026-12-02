import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));

const calls: string[] = [];
let mapRows: any[] = [];
function q(table: string) {
  const b: any = {};
  for (const m of ["select", "or", "eq", "in", "order", "range", "ilike", "limit"])
    b[m] = (...a: any[]) => { calls.push(`${table}.${m}(${a.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(",")})`); return b; };
  b.maybeSingle = () => Promise.resolve({ data: table === "categories" ? { id: "C1" } : table === "subcategories" ? { id: "S1" } : null });
  b.then = (res: any, rej: any) => Promise.resolve(table === "product_subcategory_map" ? { data: mapRows } : { data: [], count: 0 }).then(res, rej);
  return b;
}
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: () => ({ from: q }) }));

describe("Admin catalogue sub-category filter", () => {
  it("matches the product's own sub-category OR its extra sub-category links, inside the category", async () => {
    const { getProductsPage } = await import("@/lib/supabase/queries");
    calls.length = 0; mapRows = [{ product_id: "P1" }, { product_id: "P2" }, { product_id: "P1" }];
    await getProductsPage({ category: "earrings", subcategory: "jhumka" });
    expect(calls).toContain("products.eq(category_id,C1)");
    expect(calls).toContain("subcategories.eq(category_id,C1)");
    expect(calls).toContain("products.or(subcategory_id.eq.S1,id.in.(P1,P2))");
  });
  it("with no extra links it filters on the product's own sub-category", async () => {
    const { getProductsPage } = await import("@/lib/supabase/queries");
    calls.length = 0; mapRows = [];
    await getProductsPage({ category: "earrings", subcategory: "jhumka" });
    expect(calls).toContain("products.eq(subcategory_id,S1)");
  });
  it("'all' sub-categories adds no extra filter", async () => {
    const { getProductsPage } = await import("@/lib/supabase/queries");
    calls.length = 0;
    await getProductsPage({ category: "earrings", subcategory: "all" });
    expect(calls.some((c) => c.startsWith("subcategories."))).toBe(false);
  });
});
