import Link from "next/link";
import { searchProducts } from "@/lib/api";
import type { Category } from "@/lib/types";
import { taka } from "@/lib/format";
import { Filters } from "./filters";
import { Grid } from "./product-card";

export type Search = Record<string, string | string[] | undefined>;

const ALLOWED = ["q", "brand", "size", "color", "skin_type", "min_price", "max_price", "in_stock", "on_sale", "sort", "page"];
const NUMBERS = ["min_price", "max_price", "page"];

/** Keeps only parameters we know, so a mangled link still shows products. */
function clean(search: Search) {
  const query = new URLSearchParams();
  for (const key of ALLOWED) {
    const value = search[key];
    const text = Array.isArray(value) ? value.join(",") : value;
    if (!text) continue;
    if (NUMBERS.includes(key) && !/^\d{1,8}$/.test(text)) continue;
    if ((key === "in_stock" || key === "on_sale") && text !== "true") continue;
    query.set(key, text.slice(0, 300));
  }
  return query;
}

export async function Listing({
  search,
  fixed,
  path,
  categories,
}: {
  search: Promise<Search>;
  fixed: Record<string, string>;
  path: string;
  categories: Category[];
}) {
  const query = clean(await search);
  const data = await searchProducts(new URLSearchParams([...query, ...Object.entries(fixed)]));
  const pageLink = (n: number) => {
    const q = new URLSearchParams(query);
    q.set("page", String(n));
    return `${path}?${q}`;
  };
  // Each filter in use, with the link that drops just that one.
  const chips = [...query].flatMap(([key, value]) => {
    if (["q", "sort", "page"].includes(key)) return [];
    const list = ["brand", "size", "color", "skin_type"].includes(key) ? value.split(",") : [value];
    return list.map((v) => {
      const q = new URLSearchParams(query);
      const rest = list.filter((x) => x !== v);
      if (rest.length) q.set(key, rest.join(","));
      else q.delete(key);
      q.delete("page");
      const label =
        { in_stock: "In stock", on_sale: "On sale", min_price: `From ${taka(Number(v))}`, max_price: `Up to ${taka(Number(v))}` }[key] ?? v;
      return { label, href: q.size ? `${path}?${q}` : path };
    });
  });
  const filtered = [...query.keys()].some((k) => !["q", "sort", "page"].includes(k));

  return (
    <div className="lg:grid lg:grid-cols-[14rem_1fr] lg:gap-10">
      <Filters facets={data.facets} price={data.price} total={data.total} hideSkin={fixed.department === "fashion"} />
      <div>
        {chips.length > 0 && (
          <ul aria-label="Filters in use" className="mb-5 flex flex-wrap gap-2">
            {chips.map((c) => (
              <li key={c.label}>
                <Link
                  href={c.href}
                  scroll={false}
                  aria-label={`Remove filter ${c.label}`}
                  className="flex min-h-10 items-center gap-2 rounded-full bg-mist pr-3 pl-4 hover:bg-line"
                >
                  {c.label}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data.items.length > 0 ? (
          <div className="[&_ul]:lg:grid-cols-3 [&_ul]:xl:grid-cols-4">
            <Grid items={data.items} eager={4} />
          </div>
        ) : (
          <div className="bg-mist px-6 py-14 text-center">
            <h2 className="text-xl">Nothing matches that</h2>
            <p className="mx-auto mt-2 max-w-md text-soft">
              {filtered ? "Try removing a filter or two." : "Check the spelling, or browse a category instead."}
            </p>
            <ul className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2">
              {filtered && (
                <li>
                  <Link href={query.get("q") ? `${path}?q=${encodeURIComponent(query.get("q")!)}` : path} className="link font-semibold">
                    Clear filters
                  </Link>
                </li>
              )}
              {categories.map((c) => (
                <li key={c.id}>
                  <Link href={`/c/${c.slug}`} className="link">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {data.pages > 1 && (
          <nav aria-label="Pages" className="mt-12 flex items-center justify-center gap-4">
            {data.page > 1 && (
              <Link href={pageLink(data.page - 1)} className="btn-line">
                Previous
              </Link>
            )}
            <span className="tabular-nums">
              Page {data.page} of {data.pages}
            </span>
            {data.page < data.pages && (
              <Link href={pageLink(data.page + 1)} className="btn-line">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}

export function ListingFallback() {
  return (
    <div role="status" className="lg:grid lg:grid-cols-[14rem_1fr] lg:gap-10">
      <span className="sr-only">Loading products</span>
      <div className="mb-6 h-11 bg-mist lg:h-96" />
      <div className="grid grid-cols-2 gap-x-3 gap-y-9 sm:grid-cols-3 sm:gap-x-5 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="aspect-3/5 bg-mist" />
        ))}
      </div>
    </div>
  );
}
