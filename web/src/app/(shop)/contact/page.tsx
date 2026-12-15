import type { Metadata } from "next";
import Link from "next/link";
import { ContactDetails } from "@/components/policy";

export const metadata: Metadata = { title: "Contact us", alternates: { canonical: "/contact" } };

export default function ContactPage() {
  return (
    <div className="wrap pt-10 text-lg">
      <h1 className="text-3xl md:text-4xl">Contact us</h1>
      <p className="mt-3 max-w-prose">For help with an order, have your order number ready. It starts with PL.</p>
      <ContactDetails />
      <p className="mt-8">
        Sending something back? Read{" "}
        <Link href="/returns" className="link font-semibold">
          returns and refunds
        </Link>{" "}
        first.
      </p>
    </div>
  );
}
