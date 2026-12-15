"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { call, message } from "@/lib/client";
import { track } from "@/lib/pixel";
import type { Cart, Product } from "@/lib/types";
import { Price } from "./product-card";
import { Stars } from "./stars";
import { useStore } from "./store";
import { WishButton } from "./wish-button";

const unique = (xs: string[]) => [...new Set(xs)];

export function ProductView({ product, children }: { product: Product; children: React.ReactNode }) {
  const { setCart, setAdded } = useStore();
  const [variants, setVariants] = useState(product.variants);
  const colors = unique(variants.map((v) => v.color));
  const sizes = unique(variants.map((v) => v.size));
  const [color, setColor] = useState(() => (variants.find((v) => v.stock > 0) ?? variants[0])?.color ?? "");
  const [size, setSize] = useState(() => (sizes.length === 1 ? sizes[0] : ""));
  const [state, setState] = useState<{ busy?: boolean; error?: string; needSize?: boolean }>({});
  const gallery = useRef<HTMLDivElement>(null);
  const sizesBox = useRef<HTMLFieldSetElement>(null);
  const buy = useRef<HTMLButtonElement>(null);
  const [slide, setSlide] = useState(0);
  const [passed, setPassed] = useState(false);

  // Phones get a buy bar once the main button has scrolled off the top.
  useEffect(() => {
    if (!buy.current) return;
    // The tall margin counts everything below the screen as seen, so only scrolling past it matters.
    const seen = new IntersectionObserver(([e]) => setPassed(!e.isIntersecting), { rootMargin: "0px 0px 100000px 0px" });
    seen.observe(buy.current);
    return () => seen.disconnect();
  }, []);

  // The page itself is cached, so ask for today's stock and prices.
  useEffect(() => {
    let live = true;
    call<Product>(`/products/${product.slug}`)
      .then((p) => live && setVariants(p.variants))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [product.slug]);

  const find = (c: string, s: string) => variants.find((v) => v.color === c && v.size === s);
  const picked = find(color, size);
  const shown = picked ?? variants.filter((v) => v.color === color).sort((a, b) => a.price - b.price)[0];
  const range = !picked && variants.some((v) => v.color === color && v.price !== shown?.price);
  const colorOut = variants.filter((v) => v.color === color).every((v) => v.stock === 0);
  const images = [...product.images].sort((a, b) => Number(b.color === color) - Number(a.color === color));
  const swatch = (c: string) => variants.find((v) => v.color === c)?.color_hex;

  const event = (price?: number) => ({
    content_ids: [product.id],
    content_type: "product",
    content_name: product.name,
    currency: "BDT",
    value: price,
  });
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    track("ViewContent", event(shown?.price));
  });

  async function add() {
    if (!picked) {
      setState({ needSize: true });
      sizesBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      sizesBox.current?.querySelector("input")?.focus({ preventScroll: true });
      return;
    }
    setState({ busy: true });
    try {
      setCart(await call<Cart>("/cart/items", "POST", { variant_id: picked.id, qty: 1 }));
      track("AddToCart", event(picked.price));
      setAdded(picked.id);
      setState({});
    } catch (e) {
      setState({ error: message(e) });
    }
  }

  const soldOut = colorOut || picked?.stock === 0;
  return (
    <div className="wrap grid gap-6 md:grid-cols-[1.15fr_1fr] md:gap-8 md:pt-5 lg:gap-14">
      <div className="relative">
        <div
          ref={gallery}
          onScroll={(e) => {
            const el = e.currentTarget;
            setSlide(Math.round((el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth)) * (images.length - 1)) || 0);
          }}
          className="-mx-4 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-2 md:gap-3 md:overflow-visible"
        >
          {images.map((img, i) => (
            <div
              key={img.key}
              className={`relative aspect-4/5 w-full shrink-0 snap-start bg-mist md:aspect-3/4 md:w-auto ${i === 0 ? "md:col-span-2 md:aspect-4/5" : ""}`}
            >
              <Image
                src={img.url}
                alt={img.alt}
                fill
                sizes={i === 0 ? "(min-width: 768px) 50vw, 100vw" : "(min-width: 768px) 25vw, 100vw"}
                loading={i === 0 ? "eager" : "lazy"}
                className="object-cover"
              />
            </div>
          ))}
        </div>
        {images.length > 1 && (
          <p className="absolute right-0 bottom-3 rounded-full bg-white px-3 py-0.5 text-sm tabular-nums md:hidden">
            <span className="sr-only">Photo </span>
            {slide + 1} of {images.length}
          </p>
        )}
      </div>

      <div className="md:sticky md:top-24 md:self-start">
        {product.brand && <p className="text-soft">{product.brand}</p>}
        <div className="relative flex items-start justify-between gap-3">
          <h1 className="mt-1 text-3xl leading-tight md:text-4xl">{product.name}</h1>
          <WishButton id={product.id} name={product.name} className="-mr-2 shrink-0" />
        </div>
        {product.rating && (
          <a href="#reviews" className="link mt-2 inline-flex items-center gap-2">
            <Stars rating={product.rating} size={18} />
            {product.review_count} {product.review_count === 1 ? "review" : "reviews"}
          </a>
        )}
        {shown && (
          <p className="mt-3 text-xl">
            <Price price={shown.price} was={shown.compare_at_price} from={range} />
          </p>
        )}

        {colors.length > 1 && (
          <fieldset className="mt-7">
            <legend>
              <span className="font-semibold">{product.category.department === "beauty" ? "Shade" : "Colour"}</span> {color}
            </legend>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              {colors.map((c) => (
                <label
                  key={c}
                  title={c}
                  className="relative grid size-11 place-items-center rounded-full border-2 border-transparent has-checked:border-bottle has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bottle"
                >
                  <input
                    type="radio"
                    name="color"
                    className="absolute inset-0 opacity-0"
                    checked={c === color}
                    onChange={() => {
                      setColor(c);
                      // The chosen colour's photo moves to the front.
                      gallery.current?.scrollTo({ left: 0 });
                      setState({});
                    }}
                    aria-label={c}
                  />
                  <span className="size-8 rounded-full border border-ink/20" style={{ background: swatch(c) }} />
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {sizes.some(Boolean) && (
          <fieldset ref={sizesBox} className="mt-7">
            <legend className="font-semibold">Size</legend>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {sizes.map((s) => {
                const v = find(color, s);
                const out = !v || v.stock === 0;
                return (
                  <label
                    key={s}
                    className={`relative grid min-h-11 min-w-14 place-items-center rounded-sm border px-4 has-checked:border-bottle has-checked:bg-bottle has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bottle ${out ? "border-line text-soft line-through" : "border-ink"}`}
                  >
                    <input
                      type="radio"
                      name="size"
                      className="absolute inset-0 opacity-0"
                      checked={s === size}
                      onChange={() => {
                        setSize(s);
                        setState({});
                      }}
                      aria-label={out ? `${s}, sold out` : s}
                    />
                    {s}
                  </label>
                );
              })}
            </div>
            {state.needSize && (
              <p role="alert" className="mt-2 font-semibold text-sale">
                Choose a size first
              </p>
            )}
            {product.attributes.fit && <p className="mt-2.5 text-soft">{product.attributes.fit}</p>}
          </fieldset>
        )}

        <button ref={buy} className="btn mt-7 w-full text-lg" onClick={add} disabled={state.busy || soldOut}>
          {soldOut ? "Sold out" : state.busy ? "Adding…" : "Add to bag"}
        </button>
        <div aria-live="polite" className="mt-2">
          {state.error && <p className="text-sale">{state.error}</p>}
          {!state.error && picked && picked.stock > 0 && picked.stock <= 3 && <p>Only {picked.stock} left</p>}
        </div>
        {children}
      </div>
      {passed && !soldOut && (
        <div
          data-buy-bar
          className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-4 border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
        >
          <p className="min-w-0 flex-1 leading-snug">
            {shown && <Price price={shown.price} was={shown.compare_at_price} from={range} />}
            <span className="block truncate text-sm text-soft">{[color, size].filter(Boolean).join(", ")}</span>
          </p>
          <button className="btn shrink-0" onClick={add} disabled={state.busy}>
            {picked ? (state.busy ? "Adding…" : "Add to bag") : "Choose a size"}
          </button>
        </div>
      )}
    </div>
  );
}
