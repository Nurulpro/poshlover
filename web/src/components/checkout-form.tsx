"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, message } from "@/lib/client";
import { DISTRICTS } from "@/lib/districts";
import { METHOD, option, taka } from "@/lib/format";
import { track } from "@/lib/pixel";
import type { Order, PaymentMethod, StoreConfig } from "@/lib/types";
import { useStore } from "./store";

const HINT: Record<PaymentMethod, string> = {
  cod: "Pay the courier when your order arrives.",
  bkash: "You'll go to bKash to enter your number and PIN.",
  sslcommerz: "Visa, Mastercard, Nagad, Rocket and others through SSLCommerz.",
};

export function Field({
  label,
  name,
  hint,
  ...rest
}: { label: string; name: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="font-semibold">{label}</span>
      {hint && <span className="text-soft"> {hint}</span>}
      <input name={name} className="field mt-1.5" {...rest} />
    </label>
  );
}

export function CheckoutForm({ config }: { config: StoreConfig }) {
  const { cart, user, refresh } = useStore();
  const router = useRouter();
  const key = useRef("");
  const [district, setDistrict] = useState("Dhaka");
  const [method, setMethod] = useState<PaymentMethod>("cod");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The number we texted a code to, while we wait for that code.
  const [codeFor, setCodeFor] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discount: number; free_delivery: boolean } | null>(null);
  const [typed, setTyped] = useState("");
  const [couponError, setCouponError] = useState("");
  const [checking, setChecking] = useState(false);

  const applyCoupon = useCallback(async (code: string) => {
    setChecking(true);
    setCouponError("");
    try {
      setCoupon(await call("/coupon", "POST", { code }));
      setTyped("");
    } catch (e) {
      setCoupon(null);
      setCouponError(message(e));
    } finally {
      setChecking(false);
    }
  }, []);

  // Signed-in customers start with the address from their last order. undefined while we look.
  const [last, setLast] = useState<Pick<Order, "name" | "phone" | "address" | "area" | "district"> | null | undefined>();
  useEffect(() => {
    if (!user) return;
    let live = true;
    call<{ number: string }[]>("/orders")
      .then((all) => (all[0] ? call<Order>(`/orders/${all[0].number}`) : null))
      .catch(() => null)
      .then((o) => {
        if (!live) return;
        if (o) setDistrict(o.district);
        setLast(o);
      });
    return () => {
      live = false;
    };
  }, [user]);

  const started = useRef(false);
  useEffect(() => {
    if (!cart || cart.lines.length === 0 || started.current) return;
    started.current = true;
    track("InitiateCheckout", { value: cart.subtotal, currency: "BDT", num_items: cart.count });
  }, [cart]);

  // What a code takes off depends on the bag, so ask again when that changes.
  const subtotal = cart?.subtotal ?? 0;
  const applied = useRef("");
  useEffect(() => {
    applied.current = coupon?.code ?? "";
  }, [coupon]);
  useEffect(() => {
    if (applied.current && subtotal > 0) void applyCoupon(applied.current);
  }, [subtotal, applyCoupon]);

  if (!cart || user === undefined || (user && last === undefined)) {
    return (
      <p role="status" className="mt-6 min-h-96 text-soft">
        Loading your bag
      </p>
    );
  }
  if (cart.lines.length === 0 && !busy) {
    return (
      <p className="mt-6">
        Your bag is empty.{" "}
        <Link href="/shop" className="link font-semibold">
          Keep shopping
        </Link>
      </p>
    );
  }

  const discount = Math.min(coupon?.discount ?? 0, cart.subtotal);
  const free = coupon?.free_delivery || (config.free_shipping_over > 0 && cart.subtotal >= config.free_shipping_over);
  const shipping = free ? 0 : district === "Dhaka" ? config.shipping_dhaka : config.shipping_outside;
  const total = cart.subtotal - discount + shipping;

  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const resend = e.nativeEvent.submitter?.getAttribute("value") === "resend";
    if (typed.trim()) {
      setError("Apply your coupon code first, or clear it.");
      return;
    }
    setBusy(true);
    setError("");
    // One key per order, kept across retries, so a dropped connection can't order twice.
    key.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    try {
      const res = await call<{ number: string; token: string; pay_url: string | null; otp_required?: boolean }>("/checkout", "POST", {
        ...Object.fromEntries(form),
        resend_otp: resend,
        coupon: coupon?.code ?? "",
        idempotency_key: key.current,
        expected_total: total,
      });
      if (res.otp_required) {
        setCodeFor(String(form.get("phone")));
        setBusy(false);
        return;
      }
      if (res.pay_url) {
        window.location.href = res.pay_url;
        return;
      }
      router.push(`/order/${res.number}?token=${res.token}${method === "cod" ? "&payment=placed" : "&payment=failed"}`);
      void refresh();
    } catch (e) {
      setError(message(e));
      setBusy(false);
      void refresh();
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 lg:grid lg:grid-cols-[1fr_24rem] lg:gap-14">
      {/* Enter presses the first button in a form. This keeps it from being "Send a new code". */}
      <button className="hidden" disabled={busy} aria-hidden="true" tabIndex={-1} />
      <div className="space-y-10">
        <fieldset className="space-y-4">
          <legend className="mb-4 font-display text-xl font-semibold">Delivery</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" name="name" autoComplete="name" required maxLength={100} defaultValue={last?.name ?? user?.name} />
            <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" required pattern="(\+?880?|0)[ \-]*1[3-9][0-9 \-]{8,11}" title="A Bangladeshi mobile number, like 01712345678" placeholder="01712345678" defaultValue={last?.phone ?? user?.phone} onChange={() => setCodeFor("")} />
          </div>
          <Field
            label="Email"
            hint={method === "sslcommerz" ? undefined : "(optional)"}
            name="email"
            type="email"
            autoComplete="email"
            required={method === "sslcommerz"}
            defaultValue={user?.email}
          />
          <Field label="Address" name="address" autoComplete="street-address" required minLength={5} maxLength={160} placeholder="House, road, landmark" defaultValue={last?.address} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Area or thana" name="area" required maxLength={30} autoComplete="address-level3" defaultValue={last?.area} />
            <label className="block">
              <span className="font-semibold">District</span>
              <select name="district" className="field mt-1.5" value={district} onChange={(e) => setDistrict(e.target.value)}>
                {DISTRICTS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          </div>
          <Field label="Note for the courier" hint="(optional)" name="note" maxLength={300} />
        </fieldset>

        <fieldset>
          <legend className="mb-3 font-display text-xl font-semibold">Payment</legend>
          <div className="divide-y divide-line border border-line">
            {config.payment_methods.map((m) => (
              <label key={m} className="flex gap-3 p-4 has-checked:bg-blush-pale">
                <input type="radio" name="payment_method" value={m} checked={m === method} onChange={() => {
                    setMethod(m);
                    setCodeFor("");
                  }} className="mt-1 size-4" />
                <span>
                  <span className="font-semibold">{METHOD[m]}</span>
                  <span className="block text-soft">{HINT[m]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <aside className="mt-10 self-start bg-mist p-5 lg:sticky lg:top-24 lg:mt-0">
        <h2 className="text-xl">Your order</h2>
        <ul className="mt-4 space-y-4">
          {cart.lines.map((l) => (
            <li key={l.variant_id} className="flex gap-3">
              <span className="relative aspect-3/4 w-14 shrink-0 bg-white">
                {l.image && <Image src={l.image} alt="" fill sizes="56px" className="object-cover" />}
              </span>
              <span className="min-w-0 flex-1">
                {l.name}
                <span className="block text-soft">
                  {option(l)}
                  {l.qty > 1 && ` × ${l.qty}`}
                </span>
              </span>
              <span className="tabular-nums">{taka(l.price * l.qty)}</span>
            </li>
          ))}
        </ul>
        {!coupon && (
          <div className="mt-5 border-t border-line pt-4">
            <label htmlFor="coupon" className="font-semibold">
              Coupon code
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="coupon"
                className="field uppercase"
                value={typed}
                maxLength={20}
                autoComplete="off"
                autoCapitalize="characters"
                aria-describedby="coupon-error"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (typed.trim() && !checking) void applyCoupon(typed);
                }}
              />
              <button type="button" className="btn-line shrink-0" disabled={checking || busy || !typed.trim()} onClick={() => applyCoupon(typed)}>
                Apply
              </button>
            </div>
            <p id="coupon-error" role="alert" className="mt-2 text-sale empty:hidden">
              {couponError}
            </p>
          </div>
        )}
        <dl className="mt-5 space-y-1.5 border-t border-line pt-4 tabular-nums">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{taka(cart.subtotal)}</dd>
          </div>
          {coupon && (
            <div className="flex justify-between">
              <dt>
                Coupon {coupon.code}{" "}
                <button type="button" className="link ml-1" disabled={busy} onClick={() => setCoupon(null)} aria-label={`Remove coupon ${coupon.code}`}>
                  Remove
                </button>
              </dt>
              <dd>{coupon.free_delivery ? "Free delivery" : `−${taka(discount)}`}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>Delivery to {district}</dt>
            <dd>{shipping === 0 ? "Free" : taka(shipping)}</dd>
          </div>
          <div className="flex justify-between pt-2 text-lg font-semibold">
            <dt>Total</dt>
            <dd>{taka(total)}</dd>
          </div>
        </dl>
        {codeFor && (
          <div className="mt-5 bg-white p-4">
            <label className="block">
              <span className="font-semibold">Enter the 6-digit code</span>
              <span className="block text-soft">We texted it to {codeFor} to make sure the courier can reach you.</span>
              <input
                name="otp"
                className="field mt-2 text-center text-xl tracking-[0.3em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                title="6 digits"
                required
                autoFocus
              />
            </label>
            <button name="action" value="resend" formNoValidate className="link mt-3" disabled={busy}>
              Send a new code
            </button>
          </div>
        )}
        <p role="alert" className="mt-3 text-sale empty:hidden">
          {error}
        </p>
        <button className="btn mt-4 w-full text-lg" disabled={busy}>
          {busy ? "Please wait…" : codeFor ? "Confirm order" : method === "cod" ? "Place order" : `Continue to pay ${taka(total)}`}
        </button>
        <p className="mt-3 text-sm text-soft">
          By ordering you accept our{" "}
          <Link href="/terms" className="link">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/returns" className="link">
            returns policy
          </Link>
          .
        </p>
      </aside>
    </form>
  );
}
