"use client";

import Form from "next/form";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { call } from "@/lib/client";
import type { Card, Listing } from "@/lib/types";
import { Price } from "./product-card";

/** Search with products shown while typing. */
export function SearchBox({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; items: Card[]; total: number } | null>(null);
  const [open, setOpen] = useState(false);
  const q = text.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      call<Listing>(`/products?${new URLSearchParams({ q, limit: "5" })}`).then(
        (r) => live && setFound({ q, items: r.items, total: r.total }),
        () => {},
      );
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);

  const close = () => setOpen(false);
  const shown = open && q.length >= 2 && found !== null;

  function move(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      close();
      box.current?.querySelector("input")?.focus();
    }
    if (!shown || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    const stops = [...box.current!.querySelectorAll<HTMLElement>("input, a")];
    const next = stops.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1);
    e.preventDefault();
    stops[(next + stops.length) % stops.length]?.focus();
  }

  return (
    <div
      ref={box}
      className="relative w-full"
      onKeyDown={move}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}
    >
      <Form action="/shop" role="search" className="relative" onSubmit={close}>
        <label htmlFor={id} className="sr-only">
          Search products
        </label>
        <input
          id={id}
          name="q"
          type="search"
          required
          autoComplete="off"
          placeholder="Search kurtis, lipstick, SPF"
          className="field pr-12"
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
        />
        <button aria-label="Search" className="absolute inset-y-0 right-0 grid w-11 place-items-center">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </button>
      </Form>
      <p role="status" className="sr-only">
        {shown && (found.total === 1 ? "1 product found" : `${found.total} products found`)}
      </p>
      {shown && (
        <div className="absolute top-full right-0 left-0 z-40 mt-1 rounded-sm border border-line bg-white py-2 shadow-lg md:left-auto md:w-96">
          {found.items.length === 0 ? (
            <p className="px-4 py-3 text-soft">Nothing matches “{found.q}”. Check the spelling or try a shorter word.</p>
          ) : (
            <>
              <ul>
                {found.items.map((p) => (
                  <li key={p.id}>
                    <Link href={`/p/${p.slug}`} onClick={close} className="flex items-center gap-3 px-4 py-2 hover:bg-mist focus-visible:bg-mist">
                      <span className="relative aspect-3/4 w-11 shrink-0 bg-mist">
                        {p.images[0] && <Image src={p.images[0]} alt="" fill sizes="44px" className="object-cover" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{p.name}</span>
                        {p.in_stock ? <Price price={p.price} was={p.compare_at_price} from={p.has_price_range} /> : <span className="text-soft">Sold out</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {found.total > found.items.length && (
                <Link href={`/shop?${new URLSearchParams({ q: found.q })}`} onClick={close} className="link block px-4 pt-2 pb-1 font-semibold">
                  See all {found.total} results
                </Link>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
