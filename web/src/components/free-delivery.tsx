import { taka } from "@/lib/format";

/** How close the bag is to free delivery. */
export function FreeDelivery({ subtotal, over }: { subtotal: number; over: number }) {
  if (over <= 0) return null;
  const left = over - subtotal;
  return (
    <div>
      <p>
        {left > 0 ? (
          <>
            Add <span className="font-semibold">{taka(left)}</span> more for free delivery
          </>
        ) : (
          <span className="font-semibold">Your delivery is free</span>
        )}
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full rounded-full bg-bottle transition-[width] duration-300" style={{ width: `${Math.min(100, (subtotal / over) * 100)}%` }} />
      </div>
    </div>
  );
}
