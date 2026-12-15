"use client";

import Link from "next/link";
import { useLoad } from "@/components/admin/shell";
import { date, option, taka } from "@/lib/format";

type Item = { id: string; name: string; size: string; color: string; stock: number; batch_no?: string; expires_on?: string };
type Stats = { orders_today: number; sales_today: number; to_pack: number; refunds_due: number; courier_problems: number; reviews_waiting: number; low_stock: Item[]; expiring: Item[] };

function List({ title, empty, items, value }: { title: string; empty: string; items: Item[]; value: (i: Item) => string }) {
  return (
    <section>
      <h2 className="text-xl">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-soft">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {items.map((i, n) => (
            <li key={n} className="flex justify-between gap-4 py-2.5">
              <span>
                <Link href={`/admin/products/${i.id}`} className="link">
                  {i.name}
                </Link>{" "}
                <span className="text-soft">{option(i)}</span>
              </span>
              <span className="shrink-0 tabular-nums">{value(i)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Today() {
  const { data, error } = useLoad<Stats>("/admin/stats");
  if (error) return <p className="text-sale">{error}</p>;
  if (!data) return <p className="text-soft">Loading</p>;
  return (
    <>
      <h1 className="text-3xl">Today</h1>
      <dl className="mt-6 grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-3">
        {[
          ["Orders", data.orders_today, "/admin/orders"],
          ["Sales", taka(data.sales_today), "/admin/reports"],
          ["Waiting to be packed", data.to_pack, "/admin/orders?status=placed"],
          ["Refunds to send", data.refunds_due, "/admin/orders?status=refund_due"],
          ["Reviews to check", data.reviews_waiting, "/admin/reviews"],
          ["Courier problems", data.courier_problems, "/admin/orders?status=courier_problem"],
        ].map(([label, value, href]) => (
          <div key={label} className="relative bg-white p-5 hover:bg-mist">
            <dt>
              <Link href={String(href)} className="after:absolute after:inset-0">
                {label}
              </Link>
            </dt>
            <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <List title="Running low" empty="Every option has more than 3 in stock." items={data.low_stock} value={(i) => (i.stock ? `${i.stock} left` : "Sold out")} />
        <List
          title="Expiring within 90 days"
          empty="No beauty stock expires in the next 90 days."
          items={data.expiring}
          value={(i) => `${i.stock} pcs, ${date(i.expires_on!)}`}
        />
      </div>
    </>
  );
}
