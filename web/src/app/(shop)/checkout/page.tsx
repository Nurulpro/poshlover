import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckoutForm } from "@/components/checkout-form";
import { getConfig } from "@/lib/api";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default async function CheckoutPage() {
  const config = await getConfig();
  return (
    <div className="wrap pt-8">
      <h1 className="text-3xl md:text-4xl">Checkout</h1>
      <Suspense>
        <CheckoutForm config={config} />
      </Suspense>
    </div>
  );
}
