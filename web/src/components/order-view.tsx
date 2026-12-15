"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { call, message } from "@/lib/client";
import { date, dateTime, METHOD, option, PAYMENT_STATUS, STATUS, taka } from "@/lib/format";
import type { Order, OrderStatus } from "@/lib/types";
import { ReviewForm } from "./review-form";

const STEPS: OrderStatus[] = ["placed", "packed", "shipped", "delivered"];

function headline(o: Order, justPaid: string | null) {
  if (o.status === "pending_payment")
    return justPaid === "failed"
      ? ["Payment didn't go through", "You haven't been charged. Your items are held while you try again."]
      : ["Waiting for payment", "Your items are held while you pay."];
  if (o.status === "cancelled")
    return [
      "Order cancelled",
      o.payment_status === "refund_due"
        ? "Your payment came through, so we owe you a refund. We'll return it to the account you paid from."
        : o.payment_status === "refunded"
          ? "Your payment has been refunded."
          : "Nothing was charged.",
    ];
  if (justPaid) return ["Thank you, your order is placed", `We'll call ${o.phone} if we need anything before delivery.`];
  return [`Order ${o.number}`, `Placed ${date(o.created_at)}`];
}

export function OrderView() {
  const { number } = useParams<{ number: string }>();
  const search = useSearchParams();
  const token = search.get("token") ?? "";
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);
  // The item being reviewed, and those reviewed just now.
  const [reviewing, setReviewing] = useState("");
  const [thanked, setThanked] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    call<Order>(`/orders/${encodeURIComponent(number)}?token=${encodeURIComponent(token)}`)
      .then((o) => live && setOrder(o))
      .catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [number, token]);

  async function pay() {
    setPaying(true);
    setError("");
    try {
      const { pay_url } = await call<{ pay_url: string }>(
        `/orders/${encodeURIComponent(number)}/pay?token=${encodeURIComponent(token)}`,
        "POST",
      );
      window.location.href = pay_url;
    } catch (e) {
      setError(message(e));
      setPaying(false);
    }
  }

  if (!order) {
    if (!error)
      return (
        <p role="status" className="min-h-96 text-soft">
          Loading your order
        </p>
      );
    return (
      <div className="py-12">
        <h1 className="text-3xl">We can&apos;t show this order</h1>
        <p className="mt-3">
          Open it from the link you got when you ordered, or{" "}
          <Link href="/account" className="link font-semibold">
            sign in
          </Link>{" "}
          to see your orders.
        </p>
      </div>
    );
  }

  const [title, text] = headline(order, search.get("payment"));
  const step = STEPS.indexOf(order.status);
  return (
    <>
      <h1 className="text-3xl md:text-4xl">{title}</h1>
      <p className="mt-2 text-lg text-soft">{text}</p>

      {order.status === "pending_payment" && (
        <div className="mt-6 bg-blush-pale p-5">
          {order.expires_at && <p>Pay by {dateTime(order.expires_at)} to keep your items.</p>}
          <button className="btn mt-3" onClick={pay} disabled={paying}>
            {paying ? "Opening…" : `Pay ${taka(order.total)} with ${METHOD[order.payment_method]}`}
          </button>
          <p role="alert" className="mt-2 text-sale empty:hidden">
            {error}
          </p>
        </div>
      )}

      {step >= 0 && (
        <ol className="mt-8 grid grid-cols-4 gap-1.5">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={i === step ? "step" : undefined}
              className={`border-t-4 pt-2 text-sm sm:text-base ${i <= step ? "border-bottle" : "border-line text-soft"} ${i === step ? "font-semibold" : ""}`}
            >
              {STATUS[s]}
            </li>
          ))}
        </ol>
      )}

      {order.tracking_code && order.status === "shipped" && (
        <p className="mt-6 bg-mist p-4">
          Steadfast Courier has your parcel. Tracking code:{" "}
          <a className="link font-semibold" href={`https://steadfast.com.bd/t/${encodeURIComponent(order.tracking_code)}`} target="_blank" rel="noreferrer">
            {order.tracking_code}
          </a>
        </p>
      )}

      <div className="mt-10 grid gap-10 md:grid-cols-[1.5fr_1fr]">
        <section>
          <h2 className="text-xl">Items</h2>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {order.items.map((i, n) => (
              <li key={i.id}>
                <div className="flex gap-4 py-4">
                  <span className="relative aspect-3/4 w-16 shrink-0 bg-mist">
                    {i.image && <Image src={i.image} alt="" fill sizes="64px" className="object-cover" />}
                  </span>
                  <span className="flex-1">
                    {i.name}
                    <span className="block text-soft">
                      {option(i)}
                      {i.qty > 1 && ` × ${i.qty}`}
                    </span>
                  </span>
                  <span className="tabular-nums">{taka(i.price * i.qty)}</span>
                </div>
                {order.status === "delivered" &&
                  i.product_id &&
                  // Two sizes of one product share a review.
                  order.items.findIndex((x) => x.product_id === i.product_id) === n &&
                  (thanked.includes(i.product_id) ? (
                    <p role="status" className="mb-4 bg-blush-pale p-4">
                      Thank you. Your review will appear once we&apos;ve checked it.
                    </p>
                  ) : order.reviewed.includes(i.product_id) ? (
                    <p className="mb-4 text-soft">You&apos;ve reviewed this</p>
                  ) : reviewing === i.product_id ? (
                    <ReviewForm
                      order={order.number}
                      token={token}
                      product={i.product_id}
                      name={i.name}
                      onDone={() => {
                        setThanked([...thanked, i.product_id!]);
                        setReviewing("");
                      }}
                    />
                  ) : (
                    <button className="btn-line mb-4" onClick={() => setReviewing(i.product_id!)} aria-label={`Write a review of ${i.name}`}>
                      Write a review
                    </button>
                  ))}
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 tabular-nums">
            {order.discount > 0 && (
              <div className="flex justify-between">
                <dt>Coupon {order.coupon_code}</dt>
                <dd>−{taka(order.discount)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd>{order.shipping === 0 ? "Free" : taka(order.shipping)}</dd>
            </div>
            <div className="flex justify-between text-lg font-semibold">
              <dt>Total</dt>
              <dd>{taka(order.total)}</dd>
            </div>
          </dl>
        </section>
        <section className="space-y-6">
          <div>
            <h2 className="text-xl">Order number</h2>
            <p className="mt-2">{order.number}</p>
          </div>
          <div>
            <h2 className="text-xl">Delivering to</h2>
            <p className="mt-2 break-words">
              {order.name}
              <br />
              {order.phone}
              <br />
              {order.address}
              <br />
              {order.area}, {order.district}
            </p>
          </div>
          <div>
            <h2 className="text-xl">Payment</h2>
            <p className="mt-2">
              {METHOD[order.payment_method]}
              <br />
              {order.payment_method === "cod" && order.payment_status === "unpaid" && order.status !== "cancelled" && order.total > 0
                ? `Have ${taka(order.total)} ready for the courier`
                : PAYMENT_STATUS[order.payment_status]}
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
