import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderView } from "@/components/order-view";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

export default function OrderPage() {
  return (
    <div className="wrap max-w-4xl pt-8">
      <Suspense fallback={<p className="min-h-96 text-soft">Loading your order</p>}>
        <OrderView />
      </Suspense>
    </div>
  );
}
