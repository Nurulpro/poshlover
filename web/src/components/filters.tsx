"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useRef, useTransition } from "react";
import { taka } from "@/lib/format";
import type { Listing } from "@/lib/types";

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL"];
const sizeRank = (s: string) => {
  const i = SIZE_ORDER.indexOf(s);
  return i < 0 ? 100 + (parseFloat(s) || 0) : i;
};

type Props = Pick<Listing, "facets" | "price" | "total"> & { hideSkin: boolean };

export function Filters({ facets, price, total, hideSkin }: Props) {
  const router = useRouter();
  const path = usePathname();
  const applied = useSearchParams();
  // Ticks show at once, while the new results are still loading.
  const [params, setParams] = useOptimistic<URLSearchParams>(applied);
  const [pending, start] = useTransition();
  const sheet = useRef<HTMLDialogElement>(null);

  const go = (change: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(params);
    change(q);
    q.delete("page");
    start(() => {
      setParams(q);
      router.push(q.size ? `${path}?${q}` : path, { scroll: false });
    });
  };
  const chosen = (key: string) => params.get(key)?.split(",").filter(Boolean) ?? [];
  const toggle = (key: string, value: string) =>
    go((q) => {
      const now = chosen(key);
      const next = now.includes(value) ? now.filter((v) => v !== value) : [...now, value];
      if (next.length) q.set(key, next.join(","));
      else q.delete(key);
    });

  const groups = [
    { key: "size", title: "Size", values: Object.entries(facets.sizes).sort((a, b) => sizeRank(a[0]) - sizeRank(b[0])) },
    { key: "color", title: "Colour", values: Object.entries(facets.color_families) },
    { key: "skin_type", title: "Skin type", values: hideSkin ? [] : Object.entries(facets.skin_types).filter(([s]) => s !== "All") },
    { key: "brand", title: "Brand", values: Object.entries(facets.brand) },
  ].filter((g) => g.values.length > 1);
  const active =
    groups.reduce((n, g) => n + chosen(g.key).length, 0) +
    ["min_price", "max_price", "in_stock", "on_sale"].filter((k) => params.has(k)).length;

  const fields = (
    <>
      {active > 0 && (
        <button
          className="link font-semibold"
          onClick={() => go((q) => [...q.keys()].filter((k) => !["q", "sort"].includes(k)).forEach((k) => q.delete(k)))}
        >
          Clear all filters
        </button>
      )}
      <fieldset>
        <legend className="sr-only">Availability</legend>
        {[
          ["in_stock", "In stock only"],
          ["on_sale", "On sale"],
        ].map(([key, label]) => (
          <label key={key} className="flex items-center gap-3 py-2.5 lg:py-1.5">
            <input
              type="checkbox"
              className="size-5 lg:size-4"
              checked={params.get(key) === "true"}
              onChange={(e) => go((q) => (e.target.checked ? q.set(key, "true") : q.delete(key)))}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {price && price.max > price.min && (
        <form
          // Remount when the link changes, so the boxes show what is applied.
          key={`${params.get("min_price")}-${params.get("max_price")}`}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            go((q) => {
              for (const k of ["min_price", "max_price"]) {
                const v = String(form.get(k));
                if (v) q.set(k, v);
                else q.delete(k);
              }
            });
          }}
        >
          <fieldset>
            <legend className="font-semibold">Price</legend>
            <div className="mt-2 flex items-center gap-2">
              <input
                name="min_price"
                type="number"
                min={0}
                defaultValue={params.get("min_price") ?? ""}
                placeholder={taka(price.min)}
                aria-label="Lowest price in taka"
                className="field min-w-0 px-2"
              />
              <span aria-hidden="true">to</span>
              <input
                name="max_price"
                type="number"
                min={0}
                defaultValue={params.get("max_price") ?? ""}
                placeholder={taka(price.max)}
                aria-label="Highest price in taka"
                className="field min-w-0 px-2"
              />
            </div>
            <button className="link mt-2 py-1 font-semibold">Apply price</button>
          </fieldset>
        </form>
      )}
      {groups.map((g) => (
        <fieldset key={g.key}>
          <legend className="font-semibold">{g.title}</legend>
          <div className="mt-1.5 lg:max-h-64 lg:overflow-y-auto">
            {g.values.map(([value, n]) => (
              <label key={value} className="flex items-center gap-3 py-2.5 lg:py-1.5">
                <input
                  type="checkbox"
                  className="size-5 lg:size-4"
                  checked={chosen(g.key).includes(value)}
                  onChange={() => toggle(g.key, value)}
                />
                <span className="flex-1">{value}</span>
                {g.key !== "skin_type" && <span className="pr-2 text-sm text-soft tabular-nums">{n}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </>
  );

  return (
    <div className="mb-6 lg:mb-0" aria-busy={pending}>
      <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-stretch">
        <button className="btn-line lg:hidden" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}>
          Filter{active > 0 && ` (${active})`}
        </button>
        <p role="status" className="text-soft">
          {total} {total === 1 ? "product" : "products"}
        </p>
        <label>
          <span className="sr-only">Sort by</span>
          <select
            className="field"
            value={params.get("sort") ?? ""}
            onChange={(e) => go((q) => (e.target.value ? q.set("sort", e.target.value) : q.delete("sort")))}
          >
            <option value="">{params.get("q") ? "Best match" : "Newest"}</option>
            {params.get("q") && <option value="newest">Newest</option>}
            <option value="rating">Top rated</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
        </label>
      </div>

      <div className="mt-6 hidden space-y-7 lg:block">{fields}</div>

      <dialog
        ref={sheet}
        aria-label="Filters"
        className="m-0 h-dvh max-h-none w-full max-w-none translate-y-0 bg-white text-ink transition-transform duration-200 ease-out starting:open:translate-y-full lg:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
            <h2 className="text-xl">Filters</h2>
            <button className="-mr-2 grid size-11 place-items-center" aria-label="Close filters" onClick={() => sheet.current?.close()}>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="flex-1 space-y-7 overflow-y-auto p-4">{fields}</div>
          <div className="shrink-0 border-t border-line p-4">
            <button className="btn w-full text-lg" onClick={() => sheet.current?.close()}>
              {pending ? "Updating…" : `Show ${total} ${total === 1 ? "product" : "products"}`}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
