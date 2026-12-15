"use client";

import Form from "next/form";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pager, useLoad } from "@/components/admin/shell";
import { COURIER, dateTime, METHOD, PAYMENT_STATUS, STATUS, taka } from "@/lib/format";
import type { Order } from "@/lib/types";

const TABS = [
  ["", "All"],
  ["placed", "To pack"],
  ["packed", "To ship"],
  ["shipped", "On the way"],
  ["delivered", "Delivered"],
  ["pending_payment", "Awaiting payment"],
  ["cancelled", "Cancelled"],
  ["refund_due", "Refund due"],
  ["courier_problem", "Courier problem"],
];

export default function Orders() {
  const params = useSearchParams();
  const status = params.get("status") ?? "";
  const q = params.get("q") ?? "";
  const page = Number(params.get("page")) || 1;
  const link = (s: string, n = 1) => `/admin/orders?${new URLSearchParams({ status: s, q, page: String(n) })}`;
  const { data, error, loading } = useLoad<{ items: Order[]; total: number; pages: number }>(
    `/admin/orders?${new URLSearchParams({ status, q, page: String(page) })}`,
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl">Orders</h1>
        <Form action="/admin/orders" key={q} className="flex gap-2">
          <input name="q" type="search" defaultValue={q} aria-label="Find an order" placeholder="Number, phone or name" className="field w-64" />
          <button className="btn-line">Find</button>
        </Form>
      </div>
      <nav aria-label="Order status" className="mt-5 flex flex-wrap gap-x-5 border-b border-line">
        {TABS.map(([s, label]) => (
          <Link
            key={s}
            href={link(s)}
            aria-current={s === status ? "page" : undefined}
            className="-mb-px border-b-2 border-transparent py-2.5 text-soft hover:text-ink aria-[current]:border-bottle aria-[current]:font-semibold aria-[current]:text-ink"
          >
            {label}
          </Link>
        ))}
      </nav>
      {error && <p className="mt-6 text-sale">{error}</p>}
      {data && data.items.length > 0 && (status === "placed" || status === "packed") && (
        <p className="mt-4">
          <Link className="link font-semibold" href={`/admin/print?type=slip&orders=${data.items.map((o) => o.number).join(",")}`}>
            Print packing slips for these {data.items.length}
          </Link>
        </p>
      )}
      {data && (
        <div className={`mt-2 overflow-x-auto ${loading ? "opacity-60" : ""}`}>
          <table className="w-full min-w-3xl text-left">
            <thead>
              <tr className="border-b border-line text-soft [&>th]:py-3 [&>th]:pr-4 [&>th]:font-medium">
                <th>Order</th>
                <th>Time</th>
                <th>Customer</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.number} className="border-b border-line [&>td]:py-3 [&>td]:pr-4">
                  <td>
                    <Link href={`/admin/orders/${o.number}`} className="link font-semibold">
                      {o.number}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{dateTime(o.created_at)}</td>
                  <td>
                    {o.name}
                    <span className="block text-soft">
                      {o.phone}, {o.district}
                    </span>
                  </td>
                  <td>
                    {STATUS[o.status]}
                    {o.status === "shipped" && o.courier_status && (
                      <span className="block text-soft">{COURIER[o.courier_status] ?? o.courier_status}</span>
                    )}
                  </td>
                  <td>
                    {METHOD[o.payment_method]}
                    <span className={`block ${o.payment_status === "refund_due" ? "font-semibold text-sale" : "text-soft"}`}>
                      {PAYMENT_STATUS[o.payment_status]}
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{taka(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && <p className="py-10 text-center text-soft">No orders here.</p>}
          <Pager page={page} pages={data.pages} href={(n) => link(status, n)} />
        </div>
      )}
    </>
  );
}
