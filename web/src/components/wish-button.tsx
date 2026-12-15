"use client";

import { useState } from "react";
import { message } from "@/lib/client";
import { track } from "@/lib/pixel";
import { useStore } from "./store";

export function WishButton({ id, name, className = "" }: { id: string; name: string; className?: string }) {
  const { wishes, setWish } = useStore();
  const [error, setError] = useState("");
  const saved = wishes?.includes(id) ?? false;
  return (
    <>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`Save ${name} to your wishlist`}
        disabled={!wishes}
        className={`grid size-11 place-items-center ${className}`}
        onClick={async () => {
          setError("");
          try {
            await setWish(id, !saved);
            if (!saved) track("AddToWishlist", { content_ids: [id], content_type: "product" });
          } catch (e) {
            setError(message(e));
          }
        }}
      >
        <span className="grid size-9 place-items-center rounded-full bg-white">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill={saved ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            className={saved ? "text-sale" : ""}
            aria-hidden="true"
          >
            <path d="M12 20.3 4.3 12.7a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.7.8.7-.8a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7L12 20.3Z" />
          </svg>
        </span>
      </button>
      {error && (
        <span role="alert" className="absolute inset-x-0 bottom-0 z-10 bg-white p-2 text-sm text-sale">
          {error}
        </span>
      )}
    </>
  );
}
