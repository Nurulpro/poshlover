"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { call } from "@/lib/client";
import type { Cart, User } from "@/lib/types";

type Store = {
  /** null while loading */
  cart: Cart | null;
  /** undefined while loading, null when signed out */
  user: User | null | undefined;
  /** Ids of saved products, null while loading */
  wishes: string[] | null;
  setWish: (id: string, saved: boolean) => Promise<void>;
  /** The option just put in the bag, while its panel is open */
  added: string | null;
  setAdded: (variant: string | null) => void;
  /** Delivery is free from this subtotal; 0 means never */
  freeOver: number;
  setCart: (c: Cart) => void;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
};

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children, freeOver = 0 }: { children: React.ReactNode; freeOver?: number }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [wishes, setWishes] = useState<string[] | null>(null);
  const [user, setUser] = useState<User | null | undefined>();

  const refresh = useCallback(async () => {
    const [cart, me, wishes] = await Promise.allSettled([
      call<Cart>("/cart"),
      call<{ user: User | null }>("/auth/me"),
      call<string[]>("/wishlist/ids"),
    ]);
    if (cart.status === "fulfilled") setCart(cart.value);
    if (wishes.status === "fulfilled") setWishes(wishes.value);
    setUser(me.status === "fulfilled" ? me.value.user : null);
  }, []);

  const setWish = useCallback(async (id: string, saved: boolean) => {
    const apply = (on: boolean) => setWishes((w) => [...(on ? [id] : []), ...(w ?? []).filter((x) => x !== id)]);
    apply(saved);
    try {
      await call(`/wishlist/${id}`, saved ? "PUT" : "DELETE");
    } catch (e) {
      apply(!saved);
      throw e;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request finishes
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ cart, user, wishes, setWish, added, setAdded, freeOver, setCart, setUser, refresh }),
    [cart, user, wishes, setWish, added, freeOver, refresh],
  );
  return <StoreContext value={value}>{children}</StoreContext>;
}

export function useStore() {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore needs StoreProvider");
  return store;
}
