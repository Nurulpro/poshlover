"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Category } from "@/lib/types";
import { SearchBox } from "./search-box";
import { useStore } from "./store";

const icon = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function Header({ categories }: { categories: Category[] }) {
  const { cart, user, wishes } = useStore();
  const menu = useRef<HTMLDialogElement>(null);
  const close = () => menu.current?.close();
  // On phones the header gets out of the way going down and comes back going up.
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setHidden(y > last && y > 160);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const count = cart?.count ?? 0;
  const saved = wishes?.length ?? 0;
  const departments = (["fashion", "beauty"] as const).map((d) => ({
    slug: d,
    name: d === "fashion" ? "Fashion" : "Beauty",
    items: categories.filter((c) => c.department === d),
  }));

  return (
    <header className={`sticky top-0 z-30 border-b border-line bg-white transition-transform duration-200 focus-within:translate-y-0 md:translate-y-0 ${hidden ? "-translate-y-full" : ""}`}>
      <div className="wrap flex h-16 items-center gap-1 md:gap-8">
        <button className="-ml-2 grid size-11 place-items-center md:hidden" aria-label="Open menu" onClick={() => menu.current?.showModal()}>
          <svg {...icon} aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <Link href="/" className="font-display text-2xl font-bold tracking-tight text-bottle">
          Poshlover
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-5 text-[0.95rem] lg:flex">
          {categories.map((c, i) => (
            <Link
              key={c.id}
              href={`/c/${c.slug}`}
              className={`py-2 underline-offset-8 hover:underline ${i > 0 && categories[i - 1].department !== c.department ? "ml-1 border-l border-line pl-6" : ""}`}
            >
              {c.name}
            </Link>
          ))}
          <Link href="/shop?on_sale=true" className="py-2 font-semibold text-sale underline-offset-8 hover:underline">
            Sale
          </Link>
        </nav>
        <nav aria-label="Departments" className="hidden gap-5 md:flex lg:hidden">
          {departments.map((d) => (
            <Link key={d.slug} href={`/c/${d.slug}`} className="py-2 underline-offset-8 hover:underline">
              {d.name}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden w-full max-w-72 md:block">
          <SearchBox id="search-desktop" />
        </div>
        <div className="ml-auto flex items-center md:ml-0">
          <Link href="/wishlist" className="grid size-11 place-items-center" aria-label={`Wishlist, ${saved} saved`}>
            <svg {...icon} aria-hidden="true">
              <path d="M12 20.3 4.3 12.7a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.7.8.7-.8a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7L12 20.3Z" />
            </svg>
          </Link>
          <Link href="/account" className="grid size-11 place-items-center" aria-label={user ? "Your account" : "Sign in"}>
            <svg {...icon} aria-hidden="true">
              <circle cx="12" cy="8" r="3.8" />
              <path d="M4.5 20.5c.8-4 3.700-6 7.500-6s6.700 2 7.500 6" />
            </svg>
          </Link>
          <Link href="/cart" className="relative -mr-2 grid size-11 place-items-center" aria-label={`Bag, ${count} ${count === 1 ? "item" : "items"}`}>
            <svg {...icon} aria-hidden="true">
              <path d="M5 8h14l1 12.500H4L5 8Z" />
              <path d="M8.500 10.500V7a3.500 3.500 0 0 1 7 0v3.500" />
            </svg>
            {count > 0 && (
              <span className="absolute top-0.5 right-0 grid h-5 min-w-5 place-items-center rounded-full bg-sale px-1 text-xs font-semibold text-white tabular-nums">
                {count}
              </span>
            )}
          </Link>
        </div>
      </div>
      <div className="wrap pb-3 md:hidden">
        <SearchBox id="search-mobile" />
      </div>

      <dialog
        ref={menu}
        aria-label="Menu"
        onClick={(e) => e.target === e.currentTarget && close()}
        className="m-0 h-dvh max-h-none w-80 max-w-[85vw] bg-white backdrop:bg-ink/50"
      >
        <div className="flex h-16 items-center justify-between border-b border-line px-5">
          <span className="font-display text-xl font-bold text-bottle">Poshlover</span>
          <button className="-mr-2 grid size-11 place-items-center" aria-label="Close menu" onClick={close}>
            <svg {...icon} aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <nav aria-label="Categories" className="space-y-6 p-5">
          {departments.map((d) => (
            <div key={d.slug}>
              <Link href={`/c/${d.slug}`} onClick={close} className="font-display text-xl font-semibold">
                {d.name}
              </Link>
              <ul className="mt-1">
                {d.items.map((c) => (
                  <li key={c.id}>
                    <Link href={`/c/${c.slug}`} onClick={close} className="block py-2.5 text-soft">
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Link href="/shop?on_sale=true" onClick={close} className="block font-display text-xl font-semibold text-sale">
            On sale
          </Link>
        </nav>
      </dialog>
    </header>
  );
}
