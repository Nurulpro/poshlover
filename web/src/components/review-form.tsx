"use client";

import Image from "next/image";
import { useState } from "react";
import { call, message } from "@/lib/client";

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function ReviewForm({ order, token, product, name, onDone }: { order: string; token: string; product: string; name: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [photos, setPhotos] = useState<{ key: string; url: string }[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const path = (end: string) => `/orders/${encodeURIComponent(order)}/${end}?token=${encodeURIComponent(token)}`;

  async function addPhotos(input: HTMLInputElement) {
    const files = [...(input.files ?? [])].slice(0, 4 - photos.length);
    setBusy("Adding your photos…");
    setError("");
    try {
      for (const file of files) {
        const form = new FormData();
        form.set("file", file);
        const photo = await call<{ key: string; url: string }>(path("photos"), "POST", form);
        setPhotos((p) => [...p, photo]);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      input.value = "";
      setBusy("");
    }
  }

  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = new FormData(e.currentTarget).get("body");
    setBusy("Sending…");
    setError("");
    try {
      await call(path("reviews"), "POST", { product_id: product, rating, body, photos: photos.map((p) => p.key) });
      onDone();
    } catch (e) {
      setError(message(e));
      setBusy("");
    }
  }

  return (
    <form onSubmit={submit} className="mb-4 bg-mist p-4">
      <fieldset>
        <legend className="font-semibold">How was {name}?</legend>
        <div className="mt-1 flex flex-wrap items-center">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`relative grid size-11 place-items-center has-focus-visible:outline-2 has-focus-visible:outline-bottle ${n <= rating ? "text-bottle" : "text-[#8d9a94]"}`}
            >
              <input
                type="radio"
                name="rating"
                required
                className="absolute inset-0 opacity-0"
                checked={n === rating}
                onChange={() => setRating(n)}
                aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${WORDS[n]}`}
              />
              <svg width="30" height="30" viewBox="0 0 24 24" fill={n <= rating ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9L12 2.6Z" />
              </svg>
            </label>
          ))}
          <span className="ml-2">{WORDS[rating]}</span>
        </div>
      </fieldset>
      <label className="mt-3 block">
        <span className="font-semibold">Your review</span> <span className="text-soft">(optional)</span>
        <textarea name="body" rows={4} maxLength={2000} className="field mt-1.5" placeholder="Fit, colour, quality" />
      </label>
      {photos.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {photos.map((p) => (
            <li key={p.key}>
              <span className="relative block size-20 bg-white">
                <Image src={p.url} alt="Your photo" fill sizes="80px" className="object-cover" />
              </span>
              <button type="button" className="link mt-1 text-sm" onClick={() => setPhotos(photos.filter((x) => x.key !== p.key))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="btn" disabled={Boolean(busy)}>
          {busy || "Send review"}
        </button>
        {photos.length < 4 && (
          <label className="btn-line relative has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bottle">
            Add photos
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              disabled={Boolean(busy)}
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => addPhotos(e.currentTarget)}
            />
          </label>
        )}
      </div>
      <p role="alert" className="mt-3 text-sale empty:hidden">
        {error}
      </p>
      <p className="mt-3 text-sm text-soft">Your first name is shown with your review. We check each one before it appears.</p>
    </form>
  );
}
