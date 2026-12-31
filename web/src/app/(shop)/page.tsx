import { Great_Vibes } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Rail } from "@/components/product-card";
import { getCategories, getConfig, getShelf } from "@/lib/api";
import { taka } from "@/lib/format";
import type { Card } from "@/lib/types";

const script = Great_Vibes({ weight: "400", subsets: ["latin"] });

function Shelf({ title, href, items, className = "mt-14 md:mt-20" }: { title: string; href: string; items: Card[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <section className={className}>
      <div className="wrap">
        <div className="mb-5 flex items-baseline justify-between gap-4 md:mb-7">
          <h2 className="text-2xl md:text-3xl">{title}</h2>
          <Link href={href} className="link shrink-0 font-semibold">
            See all
          </Link>
        </div>
        <Rail items={items} />
      </div>
    </section>
  );
}

/** Leaves out what the page already shows, unless that would leave the row thin. */
function fresh(items: Card[], seen: Set<string>) {
  const rest = items.filter((i) => !seen.has(i.id));
  return (rest.length >= 4 ? rest : items).slice(0, 4);
}

const SPOTS = ["row-span-2", "", "col-start-2 row-start-2", "col-start-3 row-span-2 row-start-1"];

export default async function Home() {
  const [categories, config, fashion, beauty, sale] = await Promise.all([
    getCategories(),
    getConfig(),
    getShelf("department=fashion&limit=8&in_stock=true"),
    getShelf("department=beauty&limit=8&in_stock=true"),
    getShelf("on_sale=true&limit=4&in_stock=true"),
  ]);
  const shelves = await Promise.all(categories.map((c) => getShelf(`category=${c.slug}&limit=2&in_stock=true`)));
  const tiles = categories.map((c, i) => ({ ...c, image: shelves[i].items[0]?.images[0] })).filter((t) => t.image);
  // One product per category in the opening picture, clothes and beauty by turns.
  const pick = (d: string) =>
    shelves
      .filter((_, i) => categories[i].department === d)
      .map((s) => s.items[1] ?? s.items[0])
      .filter(Boolean);
  const [f, b] = [pick("fashion"), pick("beauty")];
  const hero = [f[0], b[0], b[1], f[1]].filter(Boolean);
  const onSale = new Set(sale.items.map((i) => i.id));
  const facts = [
    ["Pay when it arrives", "Cash on delivery across Bangladesh"],
    [
      `${taka(config.shipping_dhaka)} delivery in Dhaka, ${taka(config.shipping_outside)} elsewhere`,
      config.free_shipping_over > 0 ? `Free on orders over ${taka(config.free_shipping_over)}` : "Sent by courier to your door",
    ],
    ["7 days to send it back", "Unworn clothes and sealed beauty"],
  ];

  return (
    <>
      <div className="@container">
        <section className="bg-mist text-bottle md:grid md:min-h-[34rem] md:grid-cols-[1fr_1.2fr]">
          <div className="flex flex-col justify-center px-4 pt-9 pb-8 md:py-14 md:pr-8 md:pl-[max(2rem,calc((100cqw-84rem)/2+2rem))]">
            <h1 className={`${script.className} text-[3.5rem] leading-[1.05] font-normal tracking-normal [word-spacing:normal] md:text-7xl lg:text-[5.5rem]`}>
              Clothes and beauty that hold up to Dhaka weather
            </h1>
            <div className="mt-7 flex gap-3">
              <Link href="/c/fashion" className="btn whitespace-nowrap max-sm:px-4!">
                Shop fashion
              </Link>
              <Link href="/c/beauty" className="btn border whitespace-nowrap border-bottle bg-transparent! text-bottle! max-sm:px-4! hover:bg-white!">
                Shop beauty
              </Link>
            </div>
          </div>
          {hero.length === 4 && (
            <ul className="grid h-[88vw] grid-cols-3 grid-rows-2 md:h-auto">
              {hero.map((p, i) => (
                <li key={p.id} className={`group relative overflow-hidden ${SPOTS[i]}`}>
                  <Link href={`/p/${p.slug}`} aria-label={p.name} className="absolute inset-0 -outline-offset-4">
                    <Image
                      src={p.images[0]}
                      alt=""
                      fill
                      loading="eager"
                      sizes="(min-width: 768px) 28vw, 45vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-label="Delivery and returns" className="bg-blush text-bottle">
        <dl className="wrap grid gap-3 py-5 md:grid-cols-3 md:gap-8 md:py-6">
          {facts.map(([title, text]) => (
            <div key={title}>
              <dt className="font-semibold">{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav aria-label="Shop by category" className="wrap mt-12 md:mt-16">
        <h2 className="mb-5 text-2xl md:mb-7 md:text-3xl">Shop by category</h2>
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 md:grid-cols-6 md:gap-5">
          {tiles.map((c) => (
            <li key={c.id}>
              <Link href={`/c/${c.slug}`} className="group block">
                <span className="relative block aspect-4/5 overflow-hidden bg-mist">
                  <Image
                    src={c.image!}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 15vw, 30vw"
                    className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </span>
                <span className="mt-2 block font-semibold group-hover:underline">{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <Shelf title="On sale now" href="/shop?on_sale=true" items={sale.items} className="mt-14 bg-blush-pale py-10 md:mt-20 md:py-14" />
      <Shelf title="New in fashion" href="/c/fashion" items={fresh(fashion.items, onSale)} />
      <Shelf title="New in beauty" href="/c/beauty" items={fresh(beauty.items, onSale)} />
    </>
  );
}
