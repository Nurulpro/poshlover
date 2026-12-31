import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="wrap py-24 text-center">
      <h1 className="text-3xl md:text-4xl">We can&apos;t find that page</h1>
      <p className="mt-3 text-soft">The link may be old, or the product may no longer be sold.</p>
      <Link href="/shop" className="btn mt-7">
        Browse the shop
      </Link>
    </main>
  );
}
