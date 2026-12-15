import type { Metadata } from "next";
import Link from "next/link";
import { ContactDetails, Policy } from "@/components/policy";
import { getConfig } from "@/lib/api";
import { taka } from "@/lib/format";

export const metadata: Metadata = { title: "Terms and conditions", alternates: { canonical: "/terms" } };

export default async function TermsPage() {
  const config = await getConfig();
  return (
    <Policy title="Terms and conditions" updated="15 December 2026">
      <p>These terms apply when you buy from Poshlover.</p>

      <h2>Prices</h2>
      <p>Prices are in Bangladeshi taka. You pay the price shown at checkout, plus delivery.</p>

      <h2>Delivery</h2>
      <p>
        Delivery costs {taka(config.shipping_dhaka)} in Dhaka district and {taka(config.shipping_outside)} elsewhere in Bangladesh
        {config.free_shipping_over > 0 && <>. Orders over {taka(config.free_shipping_over)} are delivered free</>}.
      </p>

      <h2>Your order</h2>
      <p>
        Please give a working mobile number and a full address. We may ask you to confirm your number before we accept a cash on delivery
        order.
      </p>
      <p>We may cancel an order if an item turns out to be unavailable or was listed at the wrong price. If you paid, we refund everything.</p>

      <h2>Paying online</h2>
      <p>We hold your items for 30 minutes while you pay. After that, the order is cancelled and the items go back on sale.</p>

      <h2>Products</h2>
      <p>
        Colours can look slightly different on screen. Read the ingredients before using a beauty product, test it on a small patch of
        skin first, and stop if it irritates you.
      </p>

      <h2>Returns</h2>
      <p>
        See{" "}
        <Link href="/returns" className="link">
          returns and refunds
        </Link>
        .
      </p>

      <h2>Law</h2>
      <p>The laws of Bangladesh apply to these terms.</p>

      <h2>Contact</h2>
      <ContactDetails />
    </Policy>
  );
}
