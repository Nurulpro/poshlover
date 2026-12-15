"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { type Day, SalesChart } from "@/components/admin/sales-chart";
import { useLoad } from "@/components/admin/shell";
import { date, dhakaDay, METHOD, taka } from "@/lib/format";
import type { PaymentMethod } from "@/lib/types";

type Line = { label: string; count: number; sales: number };
type Report = {
  orders: number;
  sales: number;
  items: number;
  discount: number;
  delivery: number;
  cancelled: number;
  days: Day[];
  products: Line[];
  categories: Line[];
  districts: Line[];
  methods: Line[];
  coupons: Line[];
  previous: { orders: number; sales: number } | null;
};

const shift = (day: string, n: number) => {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function presets(today: string) {
  const first = today.slice(0, 8) + "01";
  const lastMonthEnd = shift(first, -1);
  return [
    ["Today", today, today],
    ["Last 7 days", shift(today, -6), today],
    ["Last 30 days", shift(today, -29), today],
    ["This month", first, today],
    ["Last month", lastMonthEnd.slice(0, 8) + "01", lastMonthEnd],
  ];
}

function Table({ title, unit, rows, empty = "Nothing sold." }: { title: string; unit: string; rows: Line[]; empty?: string }) {
  return (
    <section>
      <h2 className="text-xl">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-soft">{empty}</p>
      ) : (
        <table className="mt-3 w-full text-left">
          <thead>
            <tr className="border-b border-line text-soft [&>th]:py-2 [&>th]:font-medium">
              <th>Name</th>
              <th className="text-right">{unit}</th>
              <th className="text-right">Sales</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line [&>td]:py-2.5">
                <td className="pr-3">{r.label}</td>
                <td className="text-right tabular-nums">{r.count}</td>
                <td className="w-28 text-right tabular-nums">{taka(r.sales)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function change(now: number, before: number | undefined, days: number) {
  const period = days === 1 ? "the day before" : `the ${days} days before`;
  if (!before) return `Nothing sold in ${period}`;
  const percent = Math.round(((now - before) / before) * 100);
  return percent === 0 ? `Same as ${period}` : `${Math.abs(percent)}% ${percent > 0 ? "more" : "less"} than ${period}`;
}

export default function Reports() {
  const router = useRouter();
  const params = useSearchParams();
  const [today] = useState(dhakaDay);
  const from = params.get("from") ?? shift(today, -29);
  const to = params.get("to") ?? today;
  const range = `from=${from}&to=${to}`;
  const { data, error, loading } = useLoad<Report>(`/admin/reports?${range}`);
  const go = (f: string, t: string) => router.replace(`/admin/reports?from=${f}&to=${t}`, { scroll: false });
  // While a new period loads, the old figures stay up with their own dates.
  const [first, last] = data ? [data.days[0].day, data.days[data.days.length - 1].day] : [from, to];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl">Sales report</h1>
        <a className="btn-line" href={`/api/admin/reports/orders.csv?${range}`} download>
          Download orders for Excel
        </a>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {presets(today).map(([label, f, t]) => (
          <button
            key={label}
            aria-pressed={f === from && t === to}
            className="min-h-11 rounded-sm border border-line px-4 hover:bg-mist aria-pressed:border-bottle aria-pressed:bg-bottle aria-pressed:text-white"
            onClick={() => go(f, t)}
          >
            {label}
          </button>
        ))}
        <form
          key={range}
          className="flex flex-wrap items-center gap-2 lg:ml-auto"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            go(String(f.get("from")), String(f.get("to")));
          }}
        >
          <input type="date" name="from" aria-label="From" required max={today} defaultValue={from} className="field w-40" />
          <span>to</span>
          <input type="date" name="to" aria-label="To" required max={today} defaultValue={to} className="field w-40" />
          <button className="btn-line">Show</button>
        </form>
      </div>
      {error && (
        <p role="alert" className="mt-6 text-sale">
          {error}
        </p>
      )}
      {!data && !error && <p className="mt-6 text-soft">Loading</p>}
      {data && (
        <div className={loading ? "opacity-60" : ""}>
          <p className="mt-8 text-soft">
            Sales, {date(first)}
            {first !== last && ` to ${date(last)}`}
          </p>
          <p className="mt-3 font-display text-5xl font-semibold">{taka(data.sales)}</p>
          <p className="mt-1">{change(data.sales, data.previous?.sales, data.days.length)}</p>
          <dl className="mt-6 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Orders", data.orders],
              ["Average order", taka(data.orders ? Math.round(data.sales / data.orders) : 0)],
              ["Items sold", data.items],
              ["Discounts given", taka(data.discount)],
              ["Delivery charged", taka(data.delivery)],
              ["Cancelled orders", data.cancelled],
            ].map(([label, value]) => (
              <div key={label} className="bg-white p-4">
                <dt className="text-soft">{label}</dt>
                <dd className="mt-1 font-display text-2xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-soft">Sales include delivery, and leave out cancelled orders and online orders that were never paid.</p>
          {data.days.length > 1 && (
            <div className="mt-10">
              <SalesChart days={data.days} />
            </div>
          )}
          <div className="mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-2">
            <Table title="Best sellers" unit="Sold" rows={data.products} />
            <div className="space-y-10">
              <Table title="Categories" unit="Sold" rows={data.categories} />
              <Table title="Payment" unit="Orders" rows={data.methods.map((m) => ({ ...m, label: METHOD[m.label as PaymentMethod] ?? m.label }))} />
            </div>
            <Table title="Top districts" unit="Orders" rows={data.districts} />
            <Table title="Top coupons" unit="Orders" rows={data.coupons} empty="No coupons were used." />
          </div>
          <p className="mt-6 text-sm text-soft">Best sellers and categories are before discounts and delivery.</p>
        </div>
      )}
    </>
  );
}
