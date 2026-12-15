import type { Metadata } from "next";
import { Suspense } from "react";
import { Listing, ListingFallback, type Search } from "@/components/listing";
import { getCategories } from "@/lib/api";

export const metadata: Metadata = { title: "Shop everything", robots: { index: false, follow: true } };

async function Title({ search }: { search: Promise<Search> }) {
  const { q, on_sale } = await search;
  if (q) return <>Results for “{String(q)}”</>;
  return <>{on_sale === "true" ? "On sale now" : "Everything"}</>;
}

export default async function Shop({ searchParams }: PageProps<"/shop">) {
  const categories = await getCategories();
  return (
    <div className="wrap pt-8">
      <h1 className="mb-6 text-3xl break-words md:text-4xl">
        <Suspense fallback="Shop">
          <Title search={searchParams} />
        </Suspense>
      </h1>
      <Suspense fallback={<ListingFallback />}>
        <Listing search={searchParams} fixed={{}} path="/shop" categories={categories} />
      </Suspense>
    </div>
  );
}
