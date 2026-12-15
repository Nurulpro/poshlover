import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Rail } from "@/components/product-card";
import { ProductView } from "@/components/product-view";
import { Reviews } from "@/components/reviews";
import { getConfig, getProduct, getReviews, getShelf, getSitemap, SITE } from "@/lib/api";
import { taka } from "@/lib/format";

// The newest products are built ahead of time; the rest on their first visit.
export async function generateStaticParams() {
  const { products } = await getSitemap();
  return products.length ? products.slice(0, 100).map((p) => ({ slug: p.slug })) : [{ slug: "none" }];
}

export async function generateMetadata({ params }: PageProps<"/p/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProduct(slug);
  if (!p) return { title: "Product not found", robots: { index: false } };
  return {
    title: p.name,
    description: p.description.slice(0, 160),
    alternates: { canonical: `/p/${slug}` },
    openGraph: { title: p.name, description: p.description.slice(0, 160), images: p.images.slice(0, 1).map((i) => i.url) },
  };
}

export default async function ProductPage({ params }: PageProps<"/p/[slug]">) {
  const { slug } = await params;
  const [p, config] = await Promise.all([getProduct(slug), getConfig()]);
  if (!p) notFound();
  const reviews = p.review_count > 0 ? await getReviews(slug) : null;
  const more = (await getShelf(`category=${p.category.slug}&limit=5&in_stock=true`)).items.filter((i) => i.id !== p.id).slice(0, 4);
  const a = p.attributes;
  const details = [
    ["Material", a.material],
    // With sizes to choose from, the fit is shown beside them instead.
    ["Fit", p.variants.some((v) => v.size) ? undefined : a.fit],
    ["Care", a.care],
    ["Skin type", a.skin_types?.join(", ")],
    ["How to use", a.how_to_use],
    ["Ingredients", a.ingredients],
  ].filter((d): d is [string, string] => Boolean(d[1]));

  const beauty = p.category.department === "beauty";
  const facts = [
    ["Cash on delivery", "Pay the courier when it arrives"],
    [
      `${taka(config.shipping_dhaka)} delivery in Dhaka, ${taka(config.shipping_outside)} elsewhere`,
      config.free_shipping_over > 0 ? `Free on orders over ${taka(config.free_shipping_over)}` : "",
    ],
    ["7 days to return it", beauty ? "Sealed and unopened" : "Unworn, with its tags"],
  ];

  const prices = p.variants.map((v) => v.price);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.description,
    image: p.images.map((i) => new URL(i.url, SITE).href),
    brand: p.brand ? { "@type": "Brand", name: p.brand } : undefined,
    aggregateRating: p.rating ? { "@type": "AggregateRating", ratingValue: p.rating, reviewCount: p.review_count } : undefined,
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "BDT",
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: p.variants.length,
      availability: p.variants.some((v) => v.stock > 0) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: `${SITE}/p/${p.slug}`,
    },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav aria-label="Breadcrumb" className="wrap hidden pt-5 text-soft md:block">
        <Link href={`/c/${p.category.department}`} className="hover:underline">
          {beauty ? "Beauty" : "Fashion"}
        </Link>{" "}
        /{" "}
        <Link href={`/c/${p.category.slug}`} className="hover:underline">
          {p.category.name}
        </Link>
      </nav>
      <ProductView key={p.id} product={p}>
        <dl className="mt-5 divide-y divide-line bg-mist px-4">
          {facts.map(([title, text]) => (
            <div key={title} className="py-3">
              <dt className="font-semibold">{title}</dt>
              {text && <dd className="text-soft">{text}</dd>}
            </div>
          ))}
        </dl>
        <p className="mt-6 max-w-prose leading-relaxed">{p.description}</p>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {details.map(([name, value]) => (
            <div key={name} className="grid grid-cols-[7rem_1fr] gap-4 py-3">
              <dt className="font-semibold">{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </ProductView>
      {p.rating && reviews && reviews.total > 0 && <Reviews key={reviews.items[0]?.id} slug={p.slug} rating={p.rating} first={reviews} />}
      {more.length > 0 && (
        <section className="wrap mt-20">
          <h2 className="mb-6 text-2xl md:text-3xl">More in {p.category.name.toLowerCase()}</h2>
          <Rail items={more} />
        </section>
      )}
    </>
  );
}
