import { describe, it, expect } from "vitest";
import { cleanCatalogueFilters } from "@/lib/catalogueFilters";

describe("Admin catalogue filter memory", () => {
  it("keeps the filters staff applied", () => {
    expect(cleanCatalogueFilters({ q: "ARJ", category: "necklace", subcategory: "choker", status: "draft", sort: "sku", page: "3" }))
      .toBe("q=ARJ&category=necklace&subcategory=choker&status=draft&sort=sku&page=3");
    expect(cleanCatalogueFilters("?q=ARJ&category=necklace")).toBe("q=ARJ&category=necklace");
  });
  it("no filters → nothing to remember (so the page can restore the saved ones)", () => {
    expect(cleanCatalogueFilters({})).toBe("");
    expect(cleanCatalogueFilters({ category: "all", status: "all", page: "1", clear: "1" } as any)).toBe("");
  });
  it("drops unknown keys and junk (safe to read back from a cookie)", () => {
    expect(cleanCatalogueFilters("q=x&next=https://evil.example&page=abc")).toBe("q=x");
    expect(cleanCatalogueFilters(null)).toBe("");
  });
});
