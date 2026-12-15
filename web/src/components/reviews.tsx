"use client";

import Image from "next/image";
import { useState } from "react";
import { call, message } from "@/lib/client";
import { date } from "@/lib/format";
import type { Review, Reviews as Data } from "@/lib/types";
import { Stars } from "./stars";

export function Photos({ photos, name }: { photos: string[]; name: string }) {
  if (photos.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {photos.map((src, i) => (
        <li key={src}>
          <a href={src} target="_blank" rel="noreferrer" className="relative block size-24 bg-mist">
            <Image src={src} alt={`Photo ${i + 1} from ${name}`} fill sizes="96px" className="object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Entry({ r }: { r: Review }) {
  return (
    <li className="py-5">
      <Stars rating={r.rating} />
      <p className="mt-1">
        <span className="font-semibold">{r.name}</span> <span className="text-soft">{date(r.created_at)}</span>
      </p>
      {r.body && <p className="mt-2 max-w-prose break-words whitespace-pre-line">{r.body}</p>}
      <Photos photos={r.photos} name={r.name} />
      {r.reply && (
        <div className="mt-3 max-w-prose border-l-2 border-line pl-4">
          <p className="font-semibold">Reply from Poshlover</p>
          <p className="break-words whitespace-pre-line">{r.reply}</p>
        </div>
      )}
    </li>
  );
}

export function Reviews({ slug, rating, first }: { slug: string; rating: number; first: Data }) {
  const [items, setItems] = useState(first.items);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function more() {
    setBusy(true);
    setError("");
    try {
      const next = await call<Data>(`/products/${slug}/reviews?page=${page + 1}`);
      // A review approved meanwhile moves the pages along by one.
      setItems((old) => [...old, ...next.items.filter((n) => !old.some((o) => o.id === n.id))]);
      setPage(page + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="reviews" className="wrap mt-20 grid gap-8 md:grid-cols-[16rem_1fr] lg:gap-14">
      <div>
        <h2 className="text-2xl md:text-3xl">Reviews</h2>
        <p className="mt-4 flex items-center gap-3">
          <span className="font-display text-4xl font-semibold">{rating}</span>
          <span>
            <Stars rating={rating} size={18} />
            <span className="block text-soft">
              {first.total} {first.total === 1 ? "review" : "reviews"}
            </span>
          </span>
        </p>
        <ul className="mt-4 space-y-1.5">
          {[5, 4, 3, 2, 1].map((s) => {
            const n = first.stars[s] ?? 0;
            return (
              <li key={s} className="grid grid-cols-[3.5rem_1fr_2rem] items-center gap-2 tabular-nums">
                <span>
                  {s} {s === 1 ? "star" : "stars"}
                </span>
                <span className="h-2 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-full rounded-full bg-bottle" style={{ width: `${(n / first.total) * 100}%` }} />
                </span>
                <span className="text-right text-soft">{n}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-sm text-soft">Only people who bought this item from us can review it.</p>
      </div>
      <div>
        <ul className="divide-y divide-line border-y border-line">
          {items.map((r) => (
            <Entry key={r.id} r={r} />
          ))}
        </ul>
        {page < first.pages && (
          <button className="btn-line mt-5" onClick={more} disabled={busy}>
            {busy ? "Loading…" : "Show more reviews"}
          </button>
        )}
        <p role="alert" className="mt-3 text-sale empty:hidden">
          {error}
        </p>
      </div>
    </section>
  );
}
