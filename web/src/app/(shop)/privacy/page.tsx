import type { Metadata } from "next";
import { ContactDetails, Policy } from "@/components/policy";
import { getConfig } from "@/lib/api";

export const metadata: Metadata = { title: "Privacy policy", alternates: { canonical: "/privacy" } };

export default async function PrivacyPage() {
  const { pixel_id } = await getConfig();
  return (
    <Policy title="Privacy policy" updated="15 December 2026">
      <p>This page explains what we collect when you shop with us, and why.</p>

      <h2>What we collect</h2>
      <ul>
        <li>Your name, mobile number, delivery address and, if you give it, your email address.</li>
        <li>What you ordered, how you paid, and the payment reference from bKash or SSLCommerz.</li>
        <li>Products you save to your wishlist, and reviews and photos you send us. Reviews are public and show your first name.</li>
        <li>If you create an account, your password in a scrambled form that we can&apos;t read.</li>
      </ul>
      <p>We never see or store your card number, bKash PIN or one-time payment codes. You enter those with the payment company.</p>

      <h2>Who we share it with</h2>
      <ul>
        <li>Our courier gets your name, number, address, email if you gave one, and any cash to collect.</li>
        <li>bKash or SSLCommerz gets what it needs to take your payment.</li>
        <li>Our text message and email providers deliver your order updates.</li>
        {pixel_id && (
          <li>
            Meta, which runs Facebook and Instagram, learns which products you view, save, add to your bag and buy, along with your
            IP address and browser type. When you order, it also gets your mobile number and email in a scrambled form that it can
            match to its own accounts. We use this to measure our ads and show them to people who may like them.
          </li>
        )}
      </ul>
      <p>We don&apos;t sell your information.</p>

      <h2>Cookies</h2>
      <p>
        We use three cookies of our own. One remembers your bag for 30 days, one keeps you signed in for 30 days, and one remembers
        your wishlist for 90 days.{" "}
        {pixel_id
          ? "Meta also sets cookies that tell it which ads brought you here. You can block them in your browser and the shop will still work."
          : "We don't use advertising or tracking cookies."}
      </p>

      <h2>How long we keep it</h2>
      <p>We keep order records for our accounts and to handle returns. Ask us to delete your account and we&apos;ll remove what we don&apos;t need to keep by law.</p>

      <h2>Your choices</h2>
      <p>You can ask for a copy of your information, or ask us to correct or delete it.</p>
      <ContactDetails />
    </Policy>
  );
}
