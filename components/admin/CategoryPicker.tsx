"use client";
import { useState } from "react";

type Cat = { slug: string; name: string; subs: { slug: string; name: string }[] };

/** Category + Sub-category filter for Admin → Catalogue (owner request, Dec 2026). The sub-category list
 *  follows the chosen category straight away, without a page load; it only appears when that category
 *  has sub-categories. Plain named selects, so the existing GET form submits them as before. */
export function CategoryPicker({ cats, category, subcategory, className }: { cats: Cat[]; category: string; subcategory: string; className: string }) {
  const [cat, setCat] = useState(category);
  const [sub, setSub] = useState(subcategory);
  const subs = cats.find((c) => c.slug === cat)?.subs ?? [];
  return (
    <>
      <select name="category" value={cat} onChange={(e) => { setCat(e.target.value); setSub("all"); }} className={className}>
        <option value="all">All categories</option>
        {cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
      </select>
      {subs.length > 0 && (
        <select name="subcategory" value={sub} onChange={(e) => setSub(e.target.value)} className={className} aria-label="Sub-category">
          <option value="all">All sub-categories</option>
          {subs.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      )}
    </>
  );
}
