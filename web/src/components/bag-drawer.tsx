"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { option, taka } from "@/lib/format";
import { FreeDelivery } from "./free-delivery";
import { useStore } from "./store";

/** Opens when something goes into the bag: a sheet on phones, a side panel on wider screens. */
export function BagDrawer() {
  const { cart, added, setAdded, freeOver } = useStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const line = cart?.lines.find((l) => l.variant_id === added);

  useEffect(() => {
    if (added) dialog.current?.showModal();
    else dialog.current?.close();
  }, [added]);

  const close = () => setAdded(null);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="bag-title"
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && close()}
      className="fixed inset-x-0 top-auto bottom-0 m-0 w-full max-w-none translate-y-0 bg-white text-ink transition-transform duration-200 ease-out backdrop:bg-ink/50 starting:open:translate-y-full md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-h-none md:w-[26rem] md:starting:open:translate-x-full md:starting:open:translate-y-0"
    >
      <div className="flex h-full flex-col p-5 md:p-7">
        <div className="flex items-center justify-between">
          <h2 id="bag-title" className="text-2xl">
            Added to your bag
          </h2>
          <button className="-mr-2 grid size-11 place-items-center" aria-label="Close" onClick={close}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {line && (
          <div className="mt-4 flex gap-4">
            <span className="relative aspect-3/4 w-24 shrink-0 bg-mist">
              {line.image && <Image src={line.image} alt="" fill sizes="96px" className="object-cover" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{line.name}</p>
              <p className="text-soft">{option(line)}</p>
              {line.qty > 1 && <p className="text-soft">Quantity {line.qty}</p>}
              <p className="mt-2 font-semibold tabular-nums">{taka(line.price * line.qty)}</p>
            </div>
          </div>
        )}
        <div className="mt-6 space-y-4">
          {cart && <FreeDelivery subtotal={cart.subtotal} over={freeOver} />}
          <p className="flex justify-between border-t border-line pt-4 text-lg font-semibold">
            <span>
              Subtotal{" "}
              <span className="font-normal text-soft">
                ({cart?.count} {cart?.count === 1 ? "item" : "items"})
              </span>
            </span>
            <span className="tabular-nums">{taka(cart?.subtotal ?? 0)}</span>
          </p>
          <div className="grid gap-2.5">
            <Link href="/checkout" onClick={close} className="btn text-lg">
              Check out
            </Link>
            <Link href="/cart" onClick={close} className="btn-line">
              View bag
            </Link>
          </div>
        </div>
      </div>
    </dialog>
  );
}
