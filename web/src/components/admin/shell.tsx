"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { call, message } from "@/lib/client";
import { SignIn } from "../sign-in";
import { useStore } from "../store";

const NAV = [
  ["/admin", "Today"],
  ["/admin/orders", "Orders"],
  ["/admin/products", "Products"],
  ["/admin/coupons", "Coupons"],
  ["/admin/reviews", "Reviews"],
  ["/admin/reports", "Reports"],
];

// This only decides what to show. The API checks the role on every request.
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, setUser, refresh } = useStore();
  const path = usePathname();
  if (user === undefined) return <p className="p-8 text-soft">Loading</p>;
  if (!user || user.role !== "admin") {
    return (
      <div className="wrap pt-16">
        {user && <p className="mb-6">You&apos;re signed in as {user.email}, which isn&apos;t a staff account.</p>}
        <SignIn allowRegister={false} onDone={setUser} />
      </div>
    );
  }
  return (
    <>
      <header className="bg-bottle text-white print:hidden">
        <div className="wrap flex flex-wrap items-center gap-x-7 py-2">
          <span className="font-display text-lg font-bold">Poshlover</span>
          <nav aria-label="Admin" className="flex flex-wrap gap-x-5">
            {NAV.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={(href === "/admin" ? path === href : path.startsWith(href)) ? "page" : undefined}
                className="py-2 text-white/80 underline-offset-8 hover:text-white aria-[current]:font-semibold aria-[current]:text-white aria-[current]:underline"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex gap-5">
            <Link href="/" className="py-2 hover:underline">
              View shop
            </Link>
            <button
              className="py-2 hover:underline"
              onClick={async () => {
                await call("/auth/logout", "POST").catch(() => {});
                void refresh();
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="wrap flex-1 py-8 print:p-0">{children}</main>
    </>
  );
}

/** Loads admin data for the given path and reloads when the path changes. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  useEffect(() => {
    let live = true;
    call<T>(path).then(
      (data) => live && setState({ path, data }),
      (e) => live && setState({ path, error: message(e) }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  const setData = useCallback((data: T) => setState({ path, data }), [path]);
  return { data: state.data, error: state.error, loading: state.path !== path || (!state.data && !state.error), setData };
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (n: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center gap-4">
      {page > 1 && (
        <Link className="btn-line" href={href(page - 1)}>
          Previous
        </Link>
      )}
      <span>
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link className="btn-line" href={href(page + 1)}>
          Next
        </Link>
      )}
    </nav>
  );
}
