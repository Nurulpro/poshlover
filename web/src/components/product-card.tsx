import Image from "next/image";
import Link from "next/link";
import { taka } from "@/lib/format";
import type { Card } from "@/lib/types";
import { Stars } from "./stars";
import { WishButton } from "./wish-button";

export function Price({ price, was, from }: { price: number; was: number | null; from?: boolean }) {
  return (
    <span className="tabular-nums">
      {from && <span className="text-soft">From </span>}
      <span className={was ? "font-semibold text-sale" : "font-semibold"}>{taka(price)}</span>
      {was && (
        <>
          {" "}
          <s className="ml-0.5 text-soft">
            <span className="sr-only">Was </span>
            {taka(was)}
          </s>
        </>
      )}
    </span>
  );
}

const off = (p: Card) => (p.compare_at_price ? Math.floor((1 - p.price / p.compare_at_price) * 100) : 0);

export function ProductCard({ p, eager = false }: { p: Card; eager?: boolean }) {
  return (
    <article className="group relative">
      <div className="relative aspect-3/4 overflow-hidden bg-mist">
        {p.images[0] && (
          <Image
            src={p.images[0]}
            alt=""
            fill
            sizes="(min-width: 1024px) 22vw, (min-width: 640px) 33vw, 50vw"
            loading={eager ? "eager" : "lazy"}
            className={`object-cover ${p.in_stock ? "" : "opacity-60"}`}
          />
        )}
        {p.images[1] && p.in_stock && (
          <Image
            src={p.images[1]}
            alt=""
            fill
            sizes="(min-width: 1024px) 22vw, (min-width: 640px) 33vw, 50vw"
            className="hidden object-cover opacity-0 transition-opacity duration-200 group-hover:opacity-100 [@media(hover:hover)]:block"
          />
        )}
        {p.in_stock && off(p) > 0 && (
          <span className="absolute bottom-0 left-0 bg-sale px-2.5 py-1 text-sm font-semibold text-white">{off(p)}% off</span>
        )}
        {!p.in_stock && <span className="absolute bottom-0 left-0 bg-white px-3 py-1.5 text-sm font-semibold">Sold out</span>}
      </div>
      <WishButton id={p.id} name={p.name} className="absolute top-0.5 right-0.5 z-10" />
      <h3 className="mt-3 font-sans text-base leading-snug font-medium tracking-normal [font-stretch:100%]">
        <Link href={`/p/${p.slug}`} className="after:absolute after:inset-0 group-hover:underline">
          {p.name}
        </Link>
      </h3>
      <p className="mt-1">
        <Price price={p.price} was={p.compare_at_price} from={p.has_price_range} />
      </p>
      {p.rating && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-soft">
          <Stars rating={p.rating} size={14} />
          <span>({p.review_count})</span>
        </p>
      )}
      {p.colors.length > 1 && (
        <p className="mt-2 flex gap-1.5">
          <span className="sr-only">Colours: {p.colors.map((c) => c.name).join(", ")}</span>
          {p.colors.slice(0, 6).map((c) => (
            <span key={c.name} aria-hidden="true" className="size-3.5 rounded-full border border-ink/20" style={{ background: c.hex }} />
          ))}
        </p>
      )}
    </article>
  );
}

/** One row: swiped sideways on phones, a grid from tablets up. */
export function Rail({ items }: { items: Card[] }) {
  return (
    <ul className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-4 md:gap-5 md:overflow-visible md:px-0">
      {items.map((p) => (
        <li key={p.id} className="w-[43%] shrink-0 snap-start sm:w-[30%] md:w-auto">
          <ProductCard p={p} />
        </li>
      ))}
    </ul>
  );
}

export function Grid({ items, eager = 0 }: { items: Card[]; eager?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-9 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
      {items.map((p, i) => (
        <li key={p.id}>
          <ProductCard p={p} eager={i < eager} />
        </li>
      ))}
    </ul>
  );
}
