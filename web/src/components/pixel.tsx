"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { flushPixel, isPrivate, startPixel, track } from "@/lib/pixel";

export function Pixel({ id }: { id: string }) {
  const path = usePathname();
  useEffect(() => {
    if (isPrivate(path)) return;
    startPixel(id);
    track("PageView");
    flushPixel();
  }, [id, path]);
  return null;
}
