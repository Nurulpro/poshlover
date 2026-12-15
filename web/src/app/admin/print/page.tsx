"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { call, message } from "@/lib/client";
import { date, METHOD, option, taka } from "@/lib/format";
import type { Order, StoreConfig } from "@/lib/types";

type Shop = StoreConfig["shop"];

const toCollect = (o: Order) => (o.payment_status === "unpaid" ? o.total : 0);

function ShopHead({ shop }: { shop: Shop }) {
  return (
    <div>
      <p className="font-display text-2xl font-bold">Poshlover</p>
      <p className="text-sm whitespace-pre-line">{[shop.address, shop.phone, shop.email].filter(Boolean).join("\n")}</p>
    </div>
  );
}

function Invoice({ o, shop }: { o: Order; shop: Shop }) {
  return (
    <section className="break-after-page last:break-after-auto">
      <div className="flex justify-between gap-8">
        <ShopHead shop={shop} />
        <div className="text-right">
          <h1 className="text-2xl">Invoice</h1>
          <p>{o.number}</p>
          <p>{date(o.created_at)}</p>
        </div>
      </div>
      <div className="mt-8">
        <p className="font-semibold">Customer</p>
        <p>{o.name}</p>
        <p>{o.phone}</p>
        <p>
          {o.address}, {o.area}, {o.district}
        </p>
      </div>
      <table className="mt-8 w-full text-left tabular-nums">
        <thead>
          <tr className="border-b border-ink [&>th]:py-2 [&>th]:font-semibold">
            <th>Item</th>
            <th className="text-right">Price</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {o.items.map((i) => (
            <tr key={i.id} className="break-inside-avoid border-b border-line [&>td]:py-2">
              <td>
                {i.name}
                <span className="block text-sm">{[option(i), i.sku].filter(Boolean).join(", ")}</span>
              </td>
              <td className="text-right">{taka(i.price)}</td>
              <td className="text-right">{i.qty}</td>
              <td className="text-right">{taka(i.price * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-4 ml-auto w-64 space-y-1 tabular-nums [&>div]:flex [&>div]:justify-between">
        <div>
          <dt>Subtotal</dt>
          <dd>{taka(o.subtotal)}</dd>
        </div>
        {o.discount > 0 && (
          <div>
            <dt>Coupon {o.coupon_code}</dt>
            <dd>−{taka(o.discount)}</dd>
          </div>
        )}
        <div>
          <dt>Delivery</dt>
          <dd>{taka(o.shipping)}</dd>
        </div>
        <div className="border-t border-ink pt-1 text-lg font-semibold">
          <dt>Total</dt>
          <dd>{taka(o.total)}</dd>
        </div>
        <div>
          <dt>{toCollect(o) ? "To pay" : "Payment"}</dt>
          <dd>{toCollect(o) ? METHOD[o.payment_method] : `Paid, ${METHOD[o.payment_method]}`}</dd>
        </div>
      </dl>
    </section>
  );
}

function Slip({ o, shop }: { o: Order; shop: Shop }) {
  return (
    <section className="mb-4 break-inside-avoid border border-ink p-4">
      <div className="flex justify-between gap-6">
        <div>
          <p className="font-display text-2xl font-bold">{o.number}</p>
          {o.courier_id && <p>Steadfast {o.courier_id}</p>}
          <p className="mt-2 text-lg font-semibold">{o.name}</p>
          <p className="text-lg">{o.phone}</p>
          <p>
            {o.address}, {o.area}, {o.district}
          </p>
          {o.note && <p className="mt-1">Note: {o.note}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p>{toCollect(o) ? "Collect" : "Already paid"}</p>
          {toCollect(o) > 0 && <p className="font-display text-2xl font-bold">{taka(toCollect(o))}</p>}
          <p className="mt-2 text-sm">From Poshlover</p>
          <p className="text-sm">{shop.phone}</p>
        </div>
      </div>
      <ul className="mt-3 border-t border-ink pt-2">
        {o.items.map((i) => (
          <li key={i.id} className="flex gap-3">
            <span className="mt-1 size-4 shrink-0 border border-ink" aria-hidden="true" />
            <span className="font-semibold tabular-nums">{i.qty} ×</span>
            <span>
              {i.name}, {[option(i), i.sku].filter(Boolean).join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PrintPage() {
  const params = useSearchParams();
  const slip = params.get("type") === "slip";
  const numbers = params.get("orders") ?? "";
  const [data, setData] = useState<{ orders: Order[]; shop: Shop } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([
      call<StoreConfig>("/config"),
      ...numbers.split(",").filter(Boolean).map((n) => call<Order>(`/admin/orders/${encodeURIComponent(n)}`)),
    ]).then(
      ([config, ...orders]) => live && setData({ shop: (config as StoreConfig).shop, orders: orders as Order[] }),
      (e) => live && setError(message(e)),
    );
    return () => {
      live = false;
    };
  }, [numbers]);

  if (error) return <p className="text-sale">{error}</p>;
  if (!data) return <p className="text-soft">Loading</p>;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8 flex items-center gap-5 print:hidden">
        <button className="btn" onClick={() => window.print()}>
          Print
        </button>
        <Link className="link" href={`/admin/print?type=${slip ? "invoice" : "slip"}&orders=${encodeURIComponent(numbers)}`}>
          {slip ? "Show invoices instead" : "Show packing slips instead"}
        </Link>
      </div>
      {data.orders.map((o) => (slip ? <Slip key={o.number} o={o} shop={data.shop} /> : <Invoice key={o.number} o={o} shop={data.shop} />))}
    </div>
  );
}
