import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Listing, ListingFallback } from "@/components/listing";
import { getCategories } from "@/lib/api";

const DEPARTMENTS: Record<string, string> = { fashion: "Fashion", beauty: "Beauty" };

async function resolve(slug: string) {
  const categories = await getCategories();
  if (DEPARTMENTS[slug]) {
    return {
      name: DEPARTMENTS[slug],
      fixed: { department: slug } as Record<string, string>,
      department: slug,
      categories,
    };
  }
  const c = categories.find((c) => c.slug === slug);
  if (!c) return null;
  return { name: c.name, fixed: { category: slug, department: c.department }, department: c.department, categories };
}

export async function generateStaticParams() {
  return [...Object.keys(DEPARTMENTS), ...(await getCategories()).map((c) => c.slug)].map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const page = await resolve(slug);
  if (!page) return {};
  return {
    title: page.name,
    description: `Shop ${page.name.toLowerCase()} at Poshlover with cash on delivery across Bangladesh.`,
    alternates: { canonical: `/c/${slug}` },
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const page = await resolve(slug);
  if (!page) notFound();
  const siblings = page.categories.filter((c) => c.department === page.department);
  return (
    <div className="wrap pt-8">
      <h1 className="text-3xl md:text-4xl">{page.name}</h1>
      <nav aria-label="Related categories" className="-mx-4 mt-2 mb-6 flex gap-x-6 overflow-x-auto px-4 whitespace-nowrap [scrollbar-width:none] md:mx-0 md:px-0">
        {[{ slug: page.department, name: `All ${page.department}` }, ...siblings].map((c) => (
          <Link
            key={c.slug}
            href={`/c/${c.slug}`}
            aria-current={c.slug === slug ? "page" : undefined}
            className="py-2 text-soft underline-offset-8 hover:underline aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:underline"
          >
            {c.name}
          </Link>
        ))}
      </nav>
      <Suspense fallback={<ListingFallback />}>
        <Listing search={searchParams} fixed={page.fixed} path={`/c/${slug}`} categories={page.categories} />
      </Suspense>
    </div>
  );
}
