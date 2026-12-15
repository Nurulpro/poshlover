import { getConfig } from "@/lib/api";

export function Policy({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="wrap pt-10">
      <div className="max-w-[68ch] leading-relaxed [&_h2]:mt-9 [&_h2]:mb-2 [&_h2]:text-xl [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
        <h1 className="text-3xl md:text-4xl">{title}</h1>
        <p className="text-soft">Last updated {updated}</p>
        {children}
      </div>
    </article>
  );
}

/** Contact details come from SHOP_* in backend/.env; empty ones are left out. */
export async function ContactDetails() {
  const { shop } = await getConfig();
  const rows = [
    shop.phone && (
      <a key="p" className="link" href={`tel:${shop.phone.replace(/[^\d+]/g, "")}`}>
        {shop.phone}
      </a>
    ),
    shop.email && (
      <a key="e" className="link" href={`mailto:${shop.email}`}>
        {shop.email}
      </a>
    ),
    shop.address && <span key="a">{shop.address}</span>,
  ].filter(Boolean);
  if (rows.length === 0) return <p>Reply to your order confirmation and we&apos;ll help.</p>;
  return (
    <address className="mt-3 flex flex-col gap-1.5 not-italic">
      {rows.map((row, i) => (
        <span key={i}>{row}</span>
      ))}
    </address>
  );
}
