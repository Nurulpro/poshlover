"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Pager, useLoad } from "@/components/admin/shell";
import { Photos } from "@/components/reviews";
import { Stars } from "@/components/stars";
import { call, message } from "@/lib/client";
import { dateTime } from "@/lib/format";
import type { Review } from "@/lib/types";

type Status = "pending" | "approved" | "hidden";
type Row = Review & { status: Status; order: string; product: string; slug: string };

const TABS: [Status, string][] = [
  ["pending", "Waiting"],
  ["approved", "On the site"],
  ["hidden", "Hidden"],
];
const DONE: Record<Status, string> = { pending: "Waiting", approved: "Now on the site", hidden: "Hidden from the site" };

function Entry({ r }: { r: Row }) {
  const [reply, setReply] = useState(r.reply);
  const [saved, setSaved] = useState<{ status: Status; reply: string }>(r);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function save(status: Status) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await call(`/admin/reviews/${r.id}`, "POST", { status, reply });
      setNote(status === saved.status ? "Reply saved" : DONE[status]);
      setSaved({ status, reply });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-5 py-6 md:grid-cols-[1.5fr_1fr]">
      <div>
        <Stars rating={r.rating} />
        <p className="mt-1">
          <Link href={`/p/${r.slug}`} className="link font-semibold">
            {r.product}
          </Link>
        </p>
        <p className="text-soft">
          {r.name},{" "}
          <Link href={`/admin/orders/${r.order}`} className="link">
            {r.order}
          </Link>
          , {dateTime(r.created_at)}
        </p>
        {r.body && <p className="mt-2 max-w-prose break-words whitespace-pre-line">{r.body}</p>}
        <Photos photos={r.photos} name={r.name} />
      </div>
      <div>
        <label className="block">
          <span className="font-semibold">Public reply</span> <span className="text-soft">(optional)</span>
          <textarea className="field mt-1.5" rows={3} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {saved.status !== "approved" && (
            <button className="btn" disabled={busy} onClick={() => save("approved")}>
              Show on site
            </button>
          )}
          {saved.status === "approved" && reply !== saved.reply && (
            <button className="btn" disabled={busy} onClick={() => save("approved")}>
              Save reply
            </button>
          )}
          {saved.status !== "hidden" && (
            <button className="btn-line" disabled={busy} onClick={() => save("hidden")}>
              Hide
            </button>
          )}
          <span role="status">{note}</span>
        </div>
        <p role="alert" className="mt-2 text-sale empty:hidden">
          {error}
        </p>
      </div>
    </li>
  );
}

export default function ReviewsAdmin() {
  const params = useSearchParams();
  const status = params.get("status") ?? "pending";
  const page = Number(params.get("page")) || 1;
  const { data, error } = useLoad<{ items: Row[]; total: number; pages: number }>(
    `/admin/reviews?${new URLSearchParams({ status, page: String(page) })}`,
  );
  return (
    <>
      <h1 className="text-3xl">Reviews</h1>
      <nav aria-label="Review status" className="mt-5 flex flex-wrap gap-x-5 border-b border-line">
        {TABS.map(([s, label]) => (
          <Link
            key={s}
            href={`/admin/reviews?status=${s}`}
            aria-current={s === status ? "page" : undefined}
            className="-mb-px border-b-2 border-transparent py-2.5 text-soft hover:text-ink aria-[current]:border-bottle aria-[current]:font-semibold aria-[current]:text-ink"
          >
            {label}
          </Link>
        ))}
      </nav>
      {error && <p className="mt-6 text-sale">{error}</p>}
      {data && data.items.length === 0 && (
        <p className="py-10 text-soft">{status === "pending" ? "No reviews are waiting." : "No reviews here."}</p>
      )}
      {data && (
        <>
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <Entry key={r.id} r={r} />
            ))}
          </ul>
          <Pager page={page} pages={data.pages} href={(n) => `/admin/reviews?status=${status}&page=${n}`} />
        </>
      )}
    </>
  );
}
