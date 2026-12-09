import { Icon } from "@/components/ui/Icon";
export const dynamic = "force-dynamic";
import Link from "next/link";
import { getProductsPage, getPricingFormula, getCategories, getSubcategories } from "@/lib/supabase/queries";
import { liveOffer } from "@/lib/offers";
import { formatPaise, resolvePrices, overridesOf } from "@/lib/pricing";
import { geminiConfigured } from "@/lib/ai/gemini";
import { aiProvidersStatus } from "@/lib/ai/listingAgent";
import { generateContentAction, generateAllContentAction } from "@/app/actions/aiContent";
import { generateEmbeddingsAction } from "@/app/actions/embeddings";
import { Pager } from "@/components/admin/Pager";
import { getSession, can } from "@/lib/auth";
import { CatalogueRow } from "@/components/admin/CatalogueRow";
import { CatalogueSearch } from "@/components/admin/CatalogueSearch";
import { CategoryPicker } from "@/components/admin/CategoryPicker";
import { CatalogueFilterMemory } from "@/components/admin/CatalogueFilterMemory";
import { CATALOGUE_FILTER_COOKIE, cleanCatalogueFilters } from "@/lib/catalogueFilters";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const metadata = { title: "Owner Console · Catalogue" };
const PAGE_SIZE = 25;

export default async function AdminCatalogue({ searchParams }: { searchParams: { page?: string; q?: string; category?: string; subcategory?: string; status?: string; sort?: string; clear?: string } }) {
  // Keep filters while staff edit products (owner request, Dec 2026): opened with no filters → restore
  // the last ones from this device; "Clear" (?clear=1) forgets them.
  const cleared = searchParams.clear === "1";
  const activeFilters = cleanCatalogueFilters(searchParams as any);
  // Only a BARE /admin/catalogue (e.g. "← Catalogue" from a product) restores; a submitted
  // search with everything set to "All" is a deliberate reset and is respected.
  if (!cleared && Object.keys(searchParams ?? {}).length === 0) {
    const saved = cleanCatalogueFilters(decodeURIComponent(cookies().get(CATALOGUE_FILTER_COOKIE)?.value ?? ""));
    if (saved) redirect(`/admin/catalogue?${saved}`);
  }
  const page = parseInt(searchParams.page ?? "1", 10) || 1;
  const q = searchParams.q ?? "";
  const category = searchParams.category ?? "all";
  // A sub-category only counts together with its category (a stale one is ignored by the query).
  const subcategory = category !== "all" ? (searchParams.subcategory ?? "all") : "all";
  const status = searchParams.status ?? "all";
  // Newest first by default — staff who have just saved a product expect to see it at the top, not
  // buried on page 40 of an alphabetical list. "SKU A–Z" is still one click away.
  const sort: "new" | "sku" = searchParams.sort === "sku" ? "sku" : "new";
  const [{ rows, total }, formula, categories, allSubs] = await Promise.all([
    getProductsPage({ page, pageSize: PAGE_SIZE, q, category, subcategory, status, sort }),
    getPricingFormula(),
    getCategories(),
    getSubcategories().catch(() => []),
  ]);
  const ai = aiProvidersStatus();
  const imageReady = geminiConfigured();
  const session = getSession();
  const canEdit = can(session, "catalog.edit");
  const canAi = can(session, "catalog.ai");
  const canDelete = can(session, "catalog.delete");
  const canPublish = can(session, "catalog.publish");
  const canCreate = can(session, "catalog.create");
  const canPrice = can(session, "catalog.price_edit");

  async function genContent(fd: FormData) { "use server"; await generateContentAction(String(fd.get("sku"))); }
  async function genAllContent() { "use server"; await generateAllContentAction(); }
  async function genEmbeddings() { "use server"; await generateEmbeddingsAction(); }

  const Pill = ({ on, label }: { on: boolean; label: string }) => (
    <span className={`text-xs px-2.5 py-1 rounded-full ${on ? "bg-emerald-mist text-emerald-dark" : "bg-cream text-muted"}`}>{on ? "●" : "○"} {label}</span>
  );
  const sel = "rounded-xl border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-emerald";

  return (
    <main className="p-4 sm:p-6 bg-cream/40 min-h-screen">
      <CatalogueFilterMemory filters={activeFilters} cleared={cleared} />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div>
          <h1 className="font-display text-4xl text-ink">Catalogue</h1>
          <p className="text-sm text-muted">{total} products · AI-drafted pages, one-tap approve</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && <Link href="/admin/upload" className="px-4 py-2.5 text-sm font-medium rounded-full bg-ink text-white hover:bg-ink/90 transition-colors" title="Add a new product / inventory"><Icon g="＋" className="inline-block align-middle w-[1em] h-[1em]" />Add inventory</Link>}
          {canPrice && <Link href="/admin/pricing" className="px-3 py-2.5 text-sm font-medium rounded-full border border-sand text-muted hover:border-emerald hover:text-ink transition-colors" title="Pricing formula">％ Pricing</Link>}
          <Link href="/catalog" target="_blank" className="px-4 py-2.5 text-sm font-medium rounded-full bg-gold text-ink hover:opacity-90 transition-opacity"><Icon g="📤" className="inline-block align-middle w-[1em] h-[1em]" />Share Catalogue <Icon g="↗" className="inline-block align-middle w-[1em] h-[1em]" /></Link>
          {canAi && <>
            <form action={genAllContent}><button className="btn-primary px-4 py-2.5 text-sm font-medium"><Icon g="✨" className="inline-block align-middle w-[1em] h-[1em]" />Generate all AI pages</button></form>
            <form action={genEmbeddings}><button className="px-4 py-2.5 text-sm font-medium rounded-full border border-emerald text-emerald hover:bg-emerald-mist transition-colors">⌖ Build recommendations</button></form>
          </>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <span className="text-xs text-muted mr-1">AI workforce:</span>
        <Pill on={ai.groq} label="Groq (text)" /><Pill on={ai.openai} label="OpenAI (fallback)" /><Pill on={imageReady} label="Gemini (photos)" />
      </div>

      <form action="/admin/catalogue" method="get" className="flex flex-wrap gap-2 mb-4 items-stretch">
        <CatalogueSearch initialQ={q} category={category} subcategory={subcategory} status={status} />
        <CategoryPicker
          cats={categories.map((c) => ({ slug: c.slug, name: c.name, subs: allSubs.filter((x) => x.category_id === c.id).map((x) => ({ slug: x.slug, name: x.name })) }))}
          category={category} subcategory={subcategory} className={sel} />
        <select name="status" defaultValue={status} className={sel}>
          <option value="all">All statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="flagged">Flagged</option>
        </select>
        <select name="sort" defaultValue={sort} className={sel} title="Order of the list">
          <option value="new">Newest first</option>
          <option value="sku">SKU A–Z</option>
        </select>
        <button type="submit" className="px-4 py-2 rounded-xl bg-ink text-white text-sm">Search</button>
        {activeFilters && <Link href="/admin/catalogue?clear=1" className="px-3 py-2 text-sm text-muted hover:text-ink self-center">Clear</Link>}
      </form>

      <p className="text-xs text-muted mb-2">Tip: start typing a name or partial SKU for a live list. Click <b>View stock</b> on any row for colour-wise quantities.</p>
      <div className="overflow-x-auto rounded-2xl border border-sand bg-white shadow-card">
        <table className="w-full text-sm">
          <thead className="bg-cream text-muted text-left">
            <tr>
              <th className="p-3">Photo</th>
              <th className="p-3">Product · SKU</th>
              <th className="p-3">Category</th>
              <th className="p-3">Stock</th>
              <th className="p-3">Price (live)</th>
              <th className="p-3">Updates <span className="font-normal normal-case text-[10px]">· internal</span></th>
              <th className="p-3 text-right">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="p-4 text-muted">No products match.</td></tr>}
            {rows.map((p: any) => {
              const o = liveOffer(p.base_wholesale, formula);
              const wholesaleRate = resolvePrices(p.base_wholesale, formula, overridesOf(p)).wholesaleRate;
              return (
                <CatalogueRow
                  key={p.id}
                  p={{
                    id: p.id, sku: p.sku, name: p.name, status: p.status,
                    image: p.image ?? null, categoryName: p.category?.name ?? "", categorySlug: p.category?.slug ?? "all",
                    qty: p.qty ?? 0, priceLabel: formatPaise(o.price), offerPct: o.offerPct, hasOffer: o.hasOffer,
                    hasAi: !!(p.generated_content && p.generated_content.title), variants: p.variants ?? [],
                    adminTags: p.admin_tags ?? [], wholesaleLabel: formatPaise(wholesaleRate),
                    // Raw paise so the row's "Print labels" prints the same A·7w7·r·51 code as
                    // the labels page (the *Label strings above are already formatted for display).
                    pricePaise: o.price, wholesalePaise: wholesaleRate,
                  }}
                  canEdit={canEdit} canAi={canAi} canDelete={canDelete} canPublish={canPublish}
                  genContent={genContent}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager basePath="/admin/catalogue" params={{ q, category, subcategory, status, sort }} page={page} pageSize={PAGE_SIZE} total={total} />
    </main>
  );
}
