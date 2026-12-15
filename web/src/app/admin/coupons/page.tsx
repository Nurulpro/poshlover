"use client";

import { useState } from "react";
import { useLoad } from "@/components/admin/shell";
import { Field } from "@/components/checkout-form";
import { call, message } from "@/lib/client";
import { date, dhakaDay, taka } from "@/lib/format";

type Coupon = {
  id: string;
  code: string;
  kind: "percent" | "fixed" | "free_delivery";
  value: number;
  max_discount: number | null;
  min_subtotal: number;
  starts_on: string | null;
  ends_on: string | null;
  max_uses: number | null;
  per_customer: number | null;
  active: boolean;
  uses: number;
  sales: number;
  given: number;
};

function offer(c: Coupon) {
  const what =
    c.kind === "free_delivery"
      ? "Free delivery"
      : c.kind === "fixed"
        ? `${taka(c.value)} off`
        : `${c.value}% off${c.max_discount ? `, up to ${taka(c.max_discount)}` : ""}`;
  return c.min_subtotal ? `${what}, on ${taka(c.min_subtotal)} or more` : what;
}

function state(c: Coupon) {
  const today = dhakaDay();
  if (!c.active) return "Off";
  if (c.ends_on && c.ends_on < today) return "Ended";
  if (c.max_uses && c.uses >= c.max_uses) return "Fully used";
  if (c.starts_on && c.starts_on > today) return `Starts ${date(c.starts_on)}`;
  return c.ends_on ? `On until ${date(c.ends_on)}` : "On";
}

function Editor({ coupon, onSaved, onClose }: { coupon: Coupon | null; onSaved: (all: Coupon[]) => void; onClose: () => void }) {
  const [kind, setKind] = useState(coupon?.kind ?? "percent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const number = (k: string) => (form.get(k) ? Number(form.get(k)) : null);
    setBusy(true);
    setError("");
    try {
      onSaved(
        await call<Coupon[]>(coupon ? `/admin/coupons/${coupon.id}` : "/admin/coupons", coupon ? "PUT" : "POST", {
          code: form.get("code"),
          kind,
          value: number("value") ?? 0,
          max_discount: number("max_discount"),
          min_subtotal: number("min_subtotal") ?? 0,
          starts_on: form.get("starts_on") || null,
          ends_on: form.get("ends_on") || null,
          max_uses: number("max_uses"),
          per_customer: number("per_customer"),
          active: form.get("active") === "on",
        }),
      );
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  const whole = { type: "number", min: 1, step: 1, inputMode: "numeric" } as const;
  return (
    <form onSubmit={submit} className="mt-6 max-w-3xl border border-line p-5">
      <h2 className="text-xl">{coupon ? `Edit ${coupon.code}` : "New coupon"}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field
          label="Code"
          name="code"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9\-]+"
          title="English letters, numbers and hyphens"
          defaultValue={coupon?.code}
          placeholder="EID10"
          autoCapitalize="characters"
        />
        <label className="block">
          <span className="font-semibold">What it does</span>
          <select className="field mt-1.5" value={kind} onChange={(e) => setKind(e.target.value as Coupon["kind"])}>
            <option value="percent">Takes off a percentage</option>
            <option value="fixed">Takes off a fixed amount</option>
            <option value="free_delivery">Makes delivery free</option>
          </select>
        </label>
        {kind === "percent" && (
          <>
            <Field label="Percentage" name="value" required {...whole} max={100} defaultValue={coupon?.value || undefined} />
            <Field label="Most it can take off, in taka" hint="(optional)" name="max_discount" {...whole} defaultValue={coupon?.max_discount ?? undefined} />
          </>
        )}
        {kind === "fixed" && <Field label="Amount off, in taka" name="value" required {...whole} defaultValue={coupon?.value || undefined} />}
        <Field label="Smallest order, in taka" hint="(optional)" name="min_subtotal" {...whole} defaultValue={coupon?.min_subtotal || undefined} />
        <Field label="First day" hint="(optional)" name="starts_on" type="date" defaultValue={coupon?.starts_on ?? undefined} />
        <Field label="Last day" hint="(optional)" name="ends_on" type="date" defaultValue={coupon?.ends_on ?? undefined} />
        <Field label="Total uses allowed" hint="(optional)" name="max_uses" {...whole} defaultValue={coupon?.max_uses ?? undefined} />
        <Field label="Uses per customer" hint="(empty for no limit)" name="per_customer" {...whole} defaultValue={coupon ? (coupon.per_customer ?? undefined) : 1} />
      </div>
      <label className="mt-4 flex items-center gap-3">
        <input type="checkbox" name="active" className="size-5" defaultChecked={coupon?.active ?? true} />
        Customers can use this code
      </label>
      <p role="alert" className="mt-3 text-sale empty:hidden">
        {error}
      </p>
      <div className="mt-5 flex gap-3">
        <button className="btn" disabled={busy}>
          Save coupon
        </button>
        <button type="button" className="btn-line" onClick={onClose}>
          Close
        </button>
      </div>
    </form>
  );
}

export default function Coupons() {
  const { data, error, setData } = useLoad<Coupon[]>("/admin/coupons");
  // undefined: closed, null: a new coupon
  const [editing, setEditing] = useState<Coupon | null | undefined>();
  if (error) return <p className="text-sale">{error}</p>;
  if (!data) return <p className="text-soft">Loading</p>;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl">Coupons</h1>
        <button className="btn" onClick={() => setEditing(null)}>
          New coupon
        </button>
      </div>
      {editing !== undefined && (
        <Editor
          key={editing?.id ?? "new"}
          coupon={editing}
          onClose={() => setEditing(undefined)}
          onSaved={(all) => {
            setData(all);
            setEditing(undefined);
          }}
        />
      )}
      {data.length === 0 ? (
        <p className="py-10 text-soft">No coupons yet.</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-3xl text-left">
            <thead>
              <tr className="border-b border-line text-soft [&>th]:py-3 [&>th]:pr-4 [&>th]:font-medium">
                <th>Code</th>
                <th>Offer</th>
                <th>State</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Taken off</th>
                <th className="text-right">Sales</th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-b border-line [&>td]:py-3 [&>td]:pr-4">
                  <td>
                    <button
                      className="link font-semibold"
                      onClick={() => {
                        setEditing(c);
                        window.scrollTo({ top: 0 });
                      }}
                    >
                      {c.code}
                    </button>
                  </td>
                  <td>{offer(c)}</td>
                  <td className={state(c).startsWith("On") ? "" : "text-soft"}>{state(c)}</td>
                  <td className="text-right tabular-nums">
                    {c.uses}
                    {c.max_uses && ` of ${c.max_uses}`}
                  </td>
                  <td className="text-right tabular-nums">{taka(c.given)}</td>
                  <td className="text-right tabular-nums">{taka(c.sales)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
