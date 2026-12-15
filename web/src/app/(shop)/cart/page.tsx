"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { FreeDelivery } from "@/components/free-delivery";
import { useStore } from "@/components/store";
import { call, message } from "@/lib/client";
import { option, taka } from "@/lib/format";
import type { Cart, CartLine } from "@/lib/types";

export default function CartPage() {
  const { cart, setCart, freeOver } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function setQty(line: CartLine, qty: number) {
    setBusy(true);
    setError("");
    try {
      setCart(await call<Cart>("/cart/items", "PUT", { variant_id: line.variant_id, qty }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (!cart) {
    return (
      <p role="status" className="wrap min-h-96 pt-10 text-soft">
        Loading your bag
      </p>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <div className="wrap py-20 text-center">
        <h1 className="text-3xl">Your bag is empty</h1>
        <p className="mt-3 text-soft">Things you add will wait here for 30 days.</p>
        <div className="mt-7 flex justify-center gap-3">
          <Link href="/c/fashion" className="btn">
            Shop fashion
          </Link>
          <Link href="/c/beauty" className="btn-line">
            Shop beauty
          </Link>
        </div>
      </div>
    );
  }
  const blocked = cart.lines.some((l) => l.qty > l.stock);

  return (
    <div className="wrap pt-8 lg:grid lg:grid-cols-[1fr_22rem] lg:gap-14">
      <div>
        <h1 className="text-3xl md:text-4xl">Your bag</h1>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {cart.lines.map((l) => (
            <li key={l.variant_id} className="flex gap-4 py-5">
              <Link href={`/p/${l.slug}`} className="relative aspect-3/4 w-24 shrink-0 self-start bg-mist" tabIndex={-1} aria-hidden="true">
                {l.image && <Image src={l.image} alt="" fill sizes="96px" className="object-cover" />}
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-4">
                  <Link href={`/p/${l.slug}`} className="font-medium hover:underline">
                    {l.name}
                  </Link>
                  <span className="font-semibold tabular-nums">{taka(l.price * l.qty)}</span>
                </div>
                <p className="text-soft">{option(l)}</p>
                {l.stock === 0 ? (
                  <p className="mt-2 text-sale">Sold out. Remove it to check out.</p>
                ) : l.qty > l.stock ? (
                  <p className="mt-2 text-sale">Only {l.stock} left. Lower the quantity to check out.</p>
                ) : null}
                <div className="mt-3 flex items-center gap-5">
                  <label>
                    <span className="sr-only">Quantity of {l.name}</span>
                    <select className="field w-20" value={l.qty} disabled={busy} onChange={(e) => setQty(l, Number(e.target.value))}>
                      {[...new Set([...Array.from({ length: Math.min(10, l.stock) }, (_, i) => i + 1), l.qty])].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <button className="link py-2" disabled={busy} onClick={() => setQty(l, 0)} aria-label={`Remove ${l.name}`}>
                    Remove
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="mt-8 self-start bg-mist p-5 lg:sticky lg:top-24 lg:mt-16">
        <FreeDelivery subtotal={cart.subtotal} over={freeOver} />
        <p className="mt-5 flex justify-between text-lg font-semibold">
          <span>Subtotal</span>
          <span className="tabular-nums">{taka(cart.subtotal)}</span>
        </p>
        <p className="mt-1 text-soft">Delivery and coupons are worked out at checkout.</p>
        <p role="alert" className="text-sale">
          {error}
        </p>
        {blocked ? (
          <button className="btn mt-5 w-full text-lg" disabled>
            Check out
          </button>
        ) : (
          <Link href="/checkout" className="btn mt-5 w-full text-lg">
            Check out
          </Link>
        )}
      </aside>
    </div>
  );
}
