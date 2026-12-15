"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SignIn } from "@/components/sign-in";
import { useStore } from "@/components/store";
import { call, message } from "@/lib/client";
import { date, STATUS, taka } from "@/lib/format";
import type { OrderStatus } from "@/lib/types";

type Row = { number: string; status: OrderStatus; total: number; created_at: string; count: number };

function Orders() {
  const [orders, setOrders] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    call<Row[]>("/orders").then(setOrders, (e) => setError(message(e)));
  }, []);
  if (error) return <p className="text-sale">{error}</p>;
  if (!orders) return <p className="text-soft">Loading your orders</p>;
  if (orders.length === 0)
    return (
      <p>
        You haven&apos;t ordered yet.{" "}
        <Link href="/shop" className="link font-semibold">
          Start shopping
        </Link>
      </p>
    );
  return (
    <ul className="divide-y divide-line border-y border-line">
      {orders.map((o) => (
        <li key={o.number}>
          <Link href={`/order/${o.number}`} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-4 hover:bg-mist">
            <span className="font-semibold underline underline-offset-4">{o.number}</span>
            <span className="text-soft">{date(o.created_at)}</span>
            <span className="text-soft">
              {o.count} {o.count === 1 ? "item" : "items"}
            </span>
            <span className="ml-auto">{STATUS[o.status]}</span>
            <span className="w-20 text-right tabular-nums">{taka(o.total)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AccountPage() {
  const { user, setUser, refresh } = useStore();
  if (user === undefined) {
    return (
      <p role="status" className="wrap min-h-96 pt-10 text-soft">
        Loading your account
      </p>
    );
  }
  if (!user) {
    return (
      <div className="wrap grid justify-center pt-10 *:w-[min(24rem,calc(100vw-2rem))] md:pt-16">
        <SignIn
          onDone={(u) => {
            setUser(u);
            void refresh();
          }}
        />
      </div>
    );
  }
  return (
    <div className="wrap max-w-4xl pt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl md:text-4xl">Hello, {user.name}</h1>
        <div className="flex gap-5">
          {user.role === "admin" && (
            <Link href="/admin" className="link font-semibold">
              Manage the shop
            </Link>
          )}
          <button
            className="link"
            onClick={async () => {
              await call("/auth/logout", "POST").catch(() => {});
              void refresh();
            }}
          >
            Sign out
          </button>
        </div>
      </div>
      <h2 className="mt-10 mb-4 text-xl">Your orders</h2>
      <Orders />
    </div>
  );
}
