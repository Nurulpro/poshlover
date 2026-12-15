"use client";

import { taka } from "@/lib/format";

export type Day = { day: string; orders: number; sales: number };
type Bar = { label: string; short: string; orders: number; sales: number };

const fmt = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" });
  return (d: string) => f.format(new Date(d));
};
const full = fmt({ weekday: "short", day: "numeric", month: "short" });
const short = fmt({ day: "numeric", month: "short" });
const month = fmt({ month: "long", year: "numeric" });
const monthShort = fmt({ month: "short" });

/** Days for up to a month, weeks for up to half a year, months beyond that. */
function group(days: Day[]): { unit: string; bars: Bar[] } {
  const unit = days.length <= 31 ? "day" : days.length <= 184 ? "week" : "month";
  const groups = new Map<string, Day[]>();
  days.forEach((d, i) => {
    const key = unit === "day" ? d.day : unit === "week" ? String(Math.floor(i / 7)) : d.day.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  });
  const bars = [...groups.values()].map((g) => {
    const [a, b] = [g[0].day, g[g.length - 1].day];
    return {
      label: unit === "day" ? full(a) : unit === "week" ? `${short(a)} to ${short(b)}` : month(a),
      short: unit === "month" ? monthShort(a) : short(a),
      orders: g.reduce((n, d) => n + d.orders, 0),
      sales: g.reduce((n, d) => n + d.sales, 0),
    };
  });
  return { unit, bars };
}

/** A round number at or above the tallest bar that splits evenly in four. */
function ceiling(max: number) {
  const quarter = Math.max(max, 400) / 4;
  const power = 10 ** Math.floor(Math.log10(quarter));
  return 4 * power * ([1, 2, 2.5, 5].find((m) => m * power >= quarter) ?? 10);
}

const LINES = [0, 1, 2, 3, 4];

export function SalesChart({ days }: { days: Day[] }) {
  const { unit, bars } = group(days);
  const top = ceiling(Math.max(...bars.map((b) => b.sales)));
  const every = Math.ceil(bars.length / 6);
  return (
    <section>
      <h2 className="text-xl">Sales by {unit}</h2>
      <div className="mt-6 grid grid-cols-[auto_1fr] gap-x-3" aria-hidden="true">
        <div className="relative h-64 text-right text-sm text-soft tabular-nums">
          <span className="invisible">{taka(top)}</span>
          {LINES.map((i) => (
            <span key={i} className="absolute right-0 translate-y-1/2" style={{ bottom: `${i * 25}%` }}>
              {taka((top / 4) * i)}
            </span>
          ))}
        </div>
        <div className="relative h-64">
          {LINES.map((i) => (
            <span key={i} className={`absolute inset-x-0 border-t ${i ? "border-line/70" : "border-soft"}`} style={{ bottom: `${i * 25}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {bars.map((b, i) => (
              <div key={i} className="group relative flex h-full flex-1 items-end justify-center px-px hover:bg-ink/5">
                <span
                  className="w-full max-w-6 rounded-t bg-bottle group-hover:bg-bottle-deep"
                  style={{ height: `${(b.sales / top) * 100}%`, minHeight: b.sales ? 2 : 0 }}
                />
                <span
                  className={`pointer-events-none absolute top-0 z-10 hidden border border-line bg-white px-3 py-2 whitespace-nowrap shadow-md group-hover:block ${i < bars.length / 2 ? "left-full" : "right-full"}`}
                >
                  <span className="block font-semibold tabular-nums">{taka(b.sales)}</span>
                  <span className="block text-sm text-soft">
                    {b.orders} {b.orders === 1 ? "order" : "orders"}
                  </span>
                  <span className="block text-sm text-soft">{b.label}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <span />
        <div className="mt-2 flex h-5 text-sm text-soft">
          {bars.map((b, i) => (
            <span key={i} className="relative flex-1">
              {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{b.short}</span>}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-4">
        <summary className="link w-fit py-1">Show as a table</summary>
        <div className="max-h-96 overflow-y-auto">
          <table className="mt-2 w-full max-w-lg text-left tabular-nums">
            <thead>
              <tr className="border-b border-line text-soft [&>th]:py-2 [&>th]:font-medium">
                <th className="capitalize">{unit}</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Sales</th>
              </tr>
            </thead>
            <tbody>
              {bars.map((b, i) => (
                <tr key={i} className="border-b border-line [&>td]:py-2">
                  <td>{b.label}</td>
                  <td className="text-right">{b.orders}</td>
                  <td className="text-right">{taka(b.sales)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
