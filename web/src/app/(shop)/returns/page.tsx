import type { Metadata } from "next";
import { ContactDetails, Policy } from "@/components/policy";

export const metadata: Metadata = { title: "Returns and refunds", alternates: { canonical: "/returns" } };

export default function ReturnsPage() {
  return (
    <Policy title="Returns and refunds" updated="15 December 2026">
      <p>Tell us within 7 days of delivery if something isn&apos;t right.</p>

      <h2>What you can send back</h2>
      <ul>
        <li>Clothing that is unworn, unwashed and still has its tags.</li>
        <li>Makeup, skincare and fragrance that is sealed and unopened.</li>
        <li>Anything that arrived damaged, expired, or different from what you ordered, opened or not.</li>
      </ul>
      <p>For hygiene reasons, we can&apos;t take back opened beauty products unless they arrived faulty.</p>

      <h2>How to return something</h2>
      <p>
        Contact us with your order number. If the item is damaged or wrong, add a photo. We&apos;ll arrange the return and tell you where
        to send it.
      </p>

      <h2>Who pays for the return</h2>
      <p>We pay if the item was faulty or wrong. You pay the courier if you changed your mind or need another size.</p>

      <h2>Refunds</h2>
      <p>
        We check the item when it reaches us, then refund you within 7 working days. Card and bKash payments go back to the account you
        paid from. If you paid cash, we&apos;ll send the refund to a bKash or bank account you choose.
      </p>

      <h2>Cancelling an order</h2>
      <p>You can cancel free of charge until the order ships. If you already paid, we refund the full amount.</p>

      <h2>Contact</h2>
      <ContactDetails />
    </Policy>
  );
}
