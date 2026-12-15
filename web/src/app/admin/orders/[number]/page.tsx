"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useLoad } from "@/components/admin/shell";
import { call, message } from "@/lib/client";
import { COURIER, dateTime, METHOD, option, PAYMENT_STATUS, STATUS, taka } from "@/lib/format";
import type { Order, OrderStatus, StoreConfig } from "@/lib/types";

const NEXT: Partial<Record<OrderStatus, [OrderStatus, string]>> = {
  placed: ["packed", "Mark as packed"],
  packed: ["shipped", "Mark as shipped"],
  shipped: ["delivered", "Mark as delivered"],
};

export default function AdminOrder() {
  const { number } = useParams<{ number: string }>();
  const { data: o, error, setData } = useLoad<Order>(`/admin/orders/${number}`);
  const { data: config } = useLoad<StoreConfig>("/config");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setProblem("");
    try {
      setData(await call<Order>(`/admin/orders/${number}/${path}`, "POST", body));
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sale">{error}</p>;
  if (!o) return <p className="text-soft">Loading</p>;
  const next = NEXT[o.status];
  const paid = o.payments?.find((p) => p.status === "paid");
  return (
    <>
      <Link href="/admin/orders" className="link">
        All orders
      </Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl">{o.number}</h1>
          <p className="mt-1 text-soft">
            {STATUS[o.status]}, ordered {dateTime(o.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className="btn-line" href={`/admin/print?orders=${o.number}`}>
            Print invoice
          </Link>
          <Link className="btn-line" href={`/admin/print?type=slip&orders=${o.number}`}>
            Packing slip
          </Link>
          {o.status === "packed" && config?.steadfast && (
            <button className="btn" disabled={busy} onClick={() => act("book")}>
              {busy ? "Please wait…" : "Book with Steadfast"}
            </button>
          )}
          {next && (
            <button className={o.status === "packed" && config?.steadfast ? "btn-line" : "btn"} disabled={busy} onClick={() => act("status", { status: next[0] })}>
              {next[1]}
            </button>
          )}
          {o.payment_status === "refund_due" && (
            <button className="btn" disabled={busy} onClick={() => act("refunded")}>
              Mark as refunded
            </button>
          )}
          {!["cancelled", "delivered"].includes(o.status) && (
            <button
              className="btn-line text-sale"
              disabled={busy}
              onClick={() =>
                window.confirm(
                  o.status === "shipped"
                    ? `Cancel ${o.number}? Its items go back in stock, so only do this once you have the parcel back.${o.courier_id ? " This doesn't cancel it with Steadfast." : ""}`
                    : `Cancel ${o.number} and put its items back in stock?`,
                ) && act("status", { status: "cancelled" })
              }
            >
              Cancel order
            </button>
          )}
        </div>
      </div>
      <p role="alert" className="mt-3 text-sale empty:hidden">
        {problem}
      </p>
      {o.payment_status === "refund_due" && (
        <p className="mt-5 bg-blush-pale p-4">
          This customer paid {taka(paid?.amount ?? o.total)} and needs it back. Send the refund from your {METHOD[o.payment_method]}{" "}
          merchant panel, then mark it here.
        </p>
      )}
      {paid?.risky && (
        <p className="mt-5 bg-blush-pale p-4">SSLCommerz flagged this payment as risky. Call the customer to confirm before shipping.</p>
      )}

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <section>
          <h2 className="text-xl">Items</h2>
          <table className="mt-3 w-full text-left">
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id} className="border-y border-line [&>td]:py-3 [&>td]:pr-3">
                  <td>
                    {i.name}
                    <span className="block text-soft">
                      {option(i)}, SKU {i.sku}
                    </span>
                  </td>
                  <td className="whitespace-nowrap tabular-nums">
                    {i.qty} × {taka(i.price)}
                  </td>
                  <td className="text-right tabular-nums">{taka(i.qty * i.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 space-y-1 tabular-nums">
            {o.coupon_code && (
              <div className="flex justify-between">
                <dt>Coupon {o.coupon_code}</dt>
                <dd>{o.discount > 0 ? `−${taka(o.discount)}` : "Free delivery"}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd>{taka(o.shipping)}</dd>
            </div>
            <div className="flex justify-between text-lg font-semibold">
              <dt>Total</dt>
              <dd>{taka(o.total)}</dd>
            </div>
          </dl>
        </section>
        <section className="space-y-6">
          <div>
            <h2 className="text-xl">Deliver to</h2>
            <p className="mt-2 break-words">
              {o.name}
              <br />
              <a className="link" href={`tel:${o.phone}`}>
                {o.phone}
              </a>
              <br />
              {o.address}
              <br />
              {o.area}, {o.district}
            </p>
            {o.phone_verified && <p className="mt-1 text-soft">Number confirmed by text</p>}
            {o.note && <p className="mt-2 bg-mist p-3">{o.note}</p>}
          </div>
          {o.courier_status && (
            <div>
              <h2 className="text-xl">Courier</h2>
              <p className="mt-2">
                {COURIER[o.courier_status] ?? o.courier_status}
                {o.courier_id && <span className="block">Consignment {o.courier_id}</span>}
                {o.tracking_code && <span className="block">Tracking code {o.tracking_code}</span>}
              </p>
            </div>
          )}
          {o.messages && o.messages.length > 0 && (
            <div>
              <h2 className="text-xl">Messages</h2>
              <ul className="mt-2 space-y-2">
                {o.messages.map((m) => (
                  <li key={m.id} className="break-words">
                    {m.channel === "sms" ? "Text" : "Email"}, {dateTime(m.created_at)}:{" "}
                    <span className={m.status === "failed" ? "font-semibold text-sale" : ""}>
                      {{ queued: "waiting to send", sent: "sent", failed: "couldn't be sent" }[m.status]}
                    </span>
                    <span className="block text-soft">{m.body.replace(/ https?:\S+$/, "")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h2 className="text-xl">Payment</h2>
            <p className="mt-2">
              {METHOD[o.payment_method]}, {PAYMENT_STATUS[o.payment_status].toLowerCase()}
            </p>
            <ul className="mt-2 text-soft">
              {o.payments?.map((p) => (
                <li key={p.provider_ref} className="break-all">
                  {dateTime(p.created_at)}: {p.status}
                  {p.txn_id && `, transaction ${p.txn_id}`}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </>
  );
}
