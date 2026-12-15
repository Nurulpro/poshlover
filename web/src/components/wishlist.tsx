"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { call, message } from "@/lib/client";
import type { Card } from "@/lib/types";
import { Grid } from "./product-card";
import { useStore } from "./store";

export function Wishlist() {
  const { user, wishes } = useStore();
  const [items, setItems] = useState<Card[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    call<Card[]>("/wishlist").then(setItems, (e) => setError(message(e)));
  }, []);

  if (error) return <p className="text-sale">{error}</p>;
  if (!items || !wishes)
    return (
      <p role="status" className="min-h-96 text-soft">
        Loading your wishlist
      </p>
    );
  const shown = items.filter((i) => wishes.includes(i.id));
  if (shown.length === 0)
    return (
      <div className="py-12 text-center">
        <h1 className="text-3xl">Your wishlist is empty</h1>
        <p className="mt-3 text-soft">Tap the heart on anything you like to keep it here.</p>
        <Link href="/shop" className="btn mt-7">
          Browse the shop
        </Link>
      </div>
    );
  return (
    <>
      <h1 className="text-3xl md:text-4xl">Wishlist</h1>
      {user === null && (
        <p className="mt-2 text-soft">
          Saved on this device for 90 days.{" "}
          <Link href="/account" className="link">
            Sign in
          </Link>{" "}
          to keep it on all your devices.
        </p>
      )}
      <div className="mt-6">
        <Grid items={shown} />
      </div>
    </>
  );
}
