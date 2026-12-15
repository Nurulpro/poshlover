import Link from "next/link";
import { Suspense } from "react";
import { BagDrawer } from "@/components/bag-drawer";
import { Header } from "@/components/header";
import { Pixel } from "@/components/pixel";
import { StoreProvider } from "@/components/store";
import { getCategories, getConfig } from "@/lib/api";
import { taka } from "@/lib/format";

export default async function ShopLayout({ children }: LayoutProps<"/">) {
  const [categories, config] = await Promise.all([getCategories(), getConfig()]);
  return (
    <StoreProvider freeOver={config.free_shipping_over}>
      <a href="#main" className="sr-only z-50 bg-white p-3 focus:not-sr-only focus:absolute">
        Skip to content
      </a>
      <Header categories={categories} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="mt-16 bg-bottle text-white md:mt-24">
        <div className="wrap grid grid-cols-2 gap-x-6 gap-y-9 py-12 md:grid-cols-3 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="col-span-2 max-w-sm md:col-span-3 lg:col-span-1">
            <p className="font-display text-2xl font-bold">Poshlover</p>
            <p className="mt-3 text-white/80">
              Delivery is {taka(config.shipping_dhaka)} in Dhaka and {taka(config.shipping_outside)} everywhere else
              {config.free_shipping_over > 0 && <>, and free on orders over {taka(config.free_shipping_over)}</>}. Pay in
              cash when it arrives.
            </p>
          </div>
          {(["fashion", "beauty"] as const).map((d) => (
            <nav key={d} aria-label={d === "fashion" ? "Fashion categories" : "Beauty categories"}>
              <Link href={`/c/${d}`} className="font-semibold hover:underline">
                {d === "fashion" ? "Fashion" : "Beauty"}
              </Link>
              <ul className="mt-2">
                {categories
                  .filter((c) => c.department === d)
                  .map((c) => (
                    <li key={c.id}>
                      <Link href={`/c/${c.slug}`} className="block py-1 text-white/80 hover:text-white hover:underline">
                        {c.name}
                      </Link>
                    </li>
                  ))}
              </ul>
            </nav>
          ))}
          <nav aria-label="Help">
            <p className="font-semibold">Help</p>
            <ul className="mt-2">
              {[
                ["/contact", "Contact us"],
                ["/returns", "Returns and refunds"],
                ["/terms", "Terms"],
                ["/privacy", "Privacy"],
              ].map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="block py-1 text-white/80 hover:text-white hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </footer>
      <BagDrawer />
      {config.pixel_id && (
        <Suspense>
          <Pixel id={config.pixel_id} />
        </Suspense>
      )}
    </StoreProvider>
  );
}
