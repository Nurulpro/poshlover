"use client";

import Form from "next/form";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pager, useLoad } from "@/components/admin/shell";
import { taka } from "@/lib/format";

type Row = { id: string; name: string; brand: string; status: string; category: string; stock: number; price: number; image: string | null };
const STATUS_LABEL: Record<string, string> = { active: "On sale", draft: "Draft", archived: "Archived" };

export default function Products() {
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const page = Number(params.get("page")) || 1;
  const query = (n: number) => new URLSearchParams({ q, page: String(n) }).toString();
  const { data, error, loading } = useLoad<{ items: Row[]; total: number; pages: number }>(`/admin/products?${query(page)}`);
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="mr-auto text-3xl">Products</h1>
        <Form action="/admin/products" key={q} className="flex gap-2">
          <input name="q" type="search" defaultValue={q} aria-label="Find a product" placeholder="Name, brand or SKU" className="field w-60" />
          <button className="btn-line">Find</button>
        </Form>
        <Link href="/admin/products/new" className="btn">
          Add product
        </Link>
      </div>
      {error && <p className="mt-6 text-sale">{error}</p>}
      {data && (
        <div className={`mt-5 overflow-x-auto ${loading ? "opacity-60" : ""}`}>
          <table className="w-full min-w-2xl text-left">
            <thead>
              <tr className="border-b border-line text-soft [&>th]:py-3 [&>th]:pr-4 [&>th]:font-medium">
                <th>Product</th>
                <th>Category</th>
                <th>Status</th>
                <th className="text-right">In stock</th>
                <th className="text-right">Price from</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className="border-b border-line [&>td]:py-2.5 [&>td]:pr-4">
                  <td>
                    <div className="flex items-center gap-3">
                      <span className="relative h-14 w-10.5 shrink-0 bg-mist">
                        {p.image && <Image src={p.image} alt="" fill sizes="42px" className="object-cover" />}
                      </span>
                      <span>
                        <Link href={`/admin/products/${p.id}`} className="link font-semibold">
                          {p.name}
                        </Link>
                        <span className="block text-soft">{p.brand}</span>
                      </span>
                    </div>
                  </td>
                  <td>{p.category}</td>
                  <td>{STATUS_LABEL[p.status]}</td>
                  <td className={`text-right tabular-nums ${p.stock === 0 ? "font-semibold text-sale" : ""}`}>{p.stock}</td>
                  <td className="text-right tabular-nums">{p.price ? taka(p.price) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && <p className="py-10 text-center text-soft">No products found.</p>}
          <Pager page={page} pages={data.pages} href={(n) => `/admin/products?${query(n)}`} />
        </div>
      )}
    </>
  );
}
