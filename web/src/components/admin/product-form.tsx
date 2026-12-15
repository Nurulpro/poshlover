"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { call, message } from "@/lib/client";
import type { Attributes, Category, Product } from "@/lib/types";
import { Field } from "../checkout-form";

const FAMILIES = ["Black", "White", "Neutral", "Brown", "Red", "Pink", "Orange", "Yellow", "Green", "Blue", "Purple", "Multicolour"];
const SKIN = ["All", "Normal", "Dry", "Oily", "Combination", "Sensitive"];

type Row = {
  key: number;
  id?: string;
  sku: string;
  size: string;
  color: string;
  color_hex: string;
  color_family: string;
  price: string;
  compare_at_price: string;
  stock: string;
  stock_was: number;
  batch_no: string;
  expires_on: string;
};

const toRows = (p: Product | null): Row[] =>
  p
    ? p.variants.map((v, key) => ({
        key,
        id: v.id,
        sku: v.sku,
        size: v.size,
        color: v.color,
        color_hex: v.color_hex,
        color_family: v.color_family,
        price: String(v.price),
        compare_at_price: v.compare_at_price ? String(v.compare_at_price) : "",
        stock: String(v.stock),
        stock_was: v.stock,
        batch_no: v.batch_no ?? "",
        expires_on: v.expires_on ?? "",
      }))
    : [
        {
          key: 0, sku: "", size: "", color: "", color_hex: "", color_family: "", price: "", compare_at_price: "",
          stock: "0", stock_was: 0, batch_no: "", expires_on: "",
        },
      ];

export function ProductForm({ product, categories: initial }: { product: Product | null; categories: Category[] }) {
  const router = useRouter();
  const [categories, setCategories] = useState(initial);
  const [categoryId, setCategoryId] = useState(product?.category.id ?? initial[0]?.id ?? "");
  const [rows, setRows] = useState(() => toRows(product));
  const [images, setImages] = useState(product?.images ?? []);
  const [skin, setSkin] = useState(product?.attributes.skin_types ?? []);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const a = product?.attributes ?? {};
  const beauty = categories.find((c) => c.id === categoryId)?.department === "beauty";
  const colors = [...new Set(rows.map((r) => r.color.trim()).filter(Boolean))];

  const edit = (key: number, change: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));

  async function upload(files: FileList) {
    setNote(null);
    setBusy("upload");
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        const img = await call<{ key: string; url: string }>("/admin/media", "POST", form);
        setImages((list) => [...list, { ...img, alt: "", color: "" }]);
      }
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    } finally {
      setBusy("");
    }
  }

  async function addCategory() {
    const name = window.prompt(`Name of the new ${beauty ? "beauty" : "fashion"} category`);
    if (!name?.trim()) return;
    try {
      const c = await call<Category>("/admin/categories", "POST", { name, department: beauty ? "beauty" : "fashion" });
      setCategories((list) => [...list, c]);
      setCategoryId(c.id);
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    // Start from what is stored, so fields this form doesn't show survive.
    const attributes: Attributes = { ...a, tags: text("tags").split(",").map((t) => t.trim()).filter(Boolean) };
    for (const k of beauty ? (["ingredients", "how_to_use"] as const) : (["material", "fit", "care"] as const)) attributes[k] = text(k);
    if (beauty) attributes.skin_types = skin;
    setBusy("save");
    setNote(null);
    try {
      const saved = await call<Product>(product ? `/admin/products/${product.id}` : "/admin/products", product ? "PUT" : "POST", {
        name: text("name"),
        slug: text("slug"),
        brand: text("brand"),
        description: text("description"),
        category_id: categoryId,
        status: text("status"),
        attributes,
        images: images.map(({ key, alt, color }) => ({ key, alt, color: colors.includes(color) ? color : "" })),
        variants: rows.map((r) => ({
          ...r,
          price: Number(r.price),
          compare_at_price: r.compare_at_price ? Number(r.compare_at_price) : null,
          stock: Number(r.stock),
          expires_on: r.expires_on || null,
        })),
      });
      if (!product) {
        router.replace(`/admin/products/${saved.id}`);
        return;
      }
      setRows(toRows(saved));
      setImages(saved.images);
      setNote({ ok: true, text: "Saved. The shop is up to date." });
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    } finally {
      setBusy("");
    }
  }

  return (
    <form onSubmit={save} className="pb-24">
      <Link href="/admin/products" className="link">
        All products
      </Link>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl">{product?.name ?? "Add a product"}</h1>
        {product?.status === "active" && (
          <Link href={`/p/${product.slug}`} className="link">
            View in shop
          </Link>
        )}
      </div>

      <div className="mt-6 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <Field label="Name" name="name" required defaultValue={product?.name} />
          <label className="block">
            <span className="font-semibold">Description</span>
            <textarea name="description" rows={4} className="field mt-1.5" defaultValue={product?.description} />
          </label>
          {beauty ? (
            <>
              <fieldset>
                <legend className="font-semibold">Skin types</legend>
                <div className="mt-1 flex flex-wrap gap-x-5">
                  {SKIN.map((s) => (
                    <label key={s} className="flex items-center gap-2 py-1.5">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={skin.includes(s)}
                        onChange={() => setSkin((list) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]))}
                      />
                      {s}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field key="how" label="How to use" name="how_to_use" defaultValue={a.how_to_use} />
              <Field key="ing" label="Ingredients" name="ingredients" defaultValue={a.ingredients} />
            </>
          ) : (
            <>
              <Field key="mat" label="Material" name="material" defaultValue={a.material} />
              <Field key="fit" label="Fit" name="fit" defaultValue={a.fit} />
              <Field key="care" label="Care" name="care" defaultValue={a.care} />
            </>
          )}
        </div>
        <div className="space-y-4">
          <label className="block">
            <span className="font-semibold">Status</span>
            <select name="status" className="field mt-1.5" defaultValue={product?.status ?? "draft"}>
              <option value="draft">Draft, hidden from the shop</option>
              <option value="active">On sale</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <div>
            <label className="block">
              <span className="font-semibold">Category</span>
              <select className="field mt-1.5" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {(["fashion", "beauty"] as const).map((d) => (
                  <optgroup key={d} label={d === "fashion" ? "Fashion" : "Beauty"}>
                    {categories
                      .filter((c) => c.department === d)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button type="button" className="link mt-2" onClick={addCategory}>
              Add a category
            </button>
          </div>
          <Field label="Brand" name="brand" defaultValue={product?.brand} />
          <Field label="Web address" hint="(made from the name if empty)" name="slug" defaultValue={product?.slug} />
          <Field label="Search words" hint="(separate with commas)" name="tags" defaultValue={a.tags?.join(", ")} />
        </div>
      </div>

      <section className="mt-12">
        <h2 className="text-xl">Photos</h2>
        <p className="mt-1 text-soft">The first photo is the cover. Portrait photos at 900 × 1200 or larger look best.</p>
        <ul className="mt-4 flex flex-wrap gap-4">
          {images.map((img, i) => (
            <li key={img.key} className="w-36">
              <span className="relative block aspect-3/4 bg-mist">
                <Image src={img.url} alt={img.alt || `Photo ${i + 1}`} fill sizes="144px" className="object-cover" />
              </span>
              {colors.length > 0 && (
                <select
                  className="field mt-2"
                  aria-label={`Colour shown in photo ${i + 1}`}
                  value={colors.includes(img.color) ? img.color : ""}
                  onChange={(e) => setImages((list) => list.map((x) => (x === img ? { ...x, color: e.target.value } : x)))}
                >
                  <option value="">All colours</option>
                  {colors.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
              <div className="mt-1 flex justify-between">
                {i > 0 ? (
                  <button type="button" className="link py-1" onClick={() => setImages((list) => [img, ...list.filter((x) => x !== img)])}>
                    Make cover
                  </button>
                ) : (
                  <span className="py-1 text-soft">Cover</span>
                )}
                <button type="button" className="link py-1" aria-label={`Remove photo ${i + 1}`} onClick={() => setImages((list) => list.filter((x) => x !== img))}>
                  Remove
                </button>
              </div>
            </li>
          ))}
          <li>
            <label className="grid aspect-3/4 w-36 place-items-center border border-dashed border-ink p-3 text-center hover:bg-mist has-focus-visible:outline-2">
              <span>{busy === "upload" ? "Uploading…" : "Add photos"}</span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={busy === "upload"}
                onChange={async (e) => {
                  const input = e.currentTarget;
                  if (input.files?.length) await upload(input.files);
                  input.value = "";
                }}
              />
            </label>
          </li>
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="text-xl">Options</h2>
        <p className="mt-1 text-soft">
          One row for each {beauty ? "shade and volume" : "colour and size"} you sell. Leave {beauty ? "shade" : "colour"} empty if there
          is no choice.
        </p>
        <div className="mt-4 overflow-x-auto pb-2">
          <table className="w-full min-w-5xl text-left">
            <thead>
              <tr className="text-sm [&>th]:pr-2 [&>th]:pb-1.5 [&>th]:font-semibold">
                <th>SKU</th>
                <th>{beauty ? "Shade" : "Colour"}</th>
                <th>Swatch</th>
                <th>Colour filter</th>
                <th>{beauty ? "Volume" : "Size"}</th>
                <th>Price ৳</th>
                <th>Old price ৳</th>
                <th>Stock</th>
                {beauty && <th>Batch</th>}
                {beauty && <th>Expires</th>}
                <th>
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const cell = (k: "sku" | "color" | "size" | "price" | "compare_at_price" | "stock" | "batch_no" | "expires_on", label: string, extra = {}) => (
                  <input className="field px-2" aria-label={`${label}, option ${i + 1}`} value={r[k]} onChange={(e) => edit(r.key, { [k]: e.target.value })} {...extra} />
                );
                return (
                  <tr key={r.key} className="align-top [&>td]:pr-2 [&>td]:pb-2">
                    <td className="w-32">{cell("sku", "SKU", { required: true })}</td>
                    <td className="w-36">{cell("color", beauty ? "Shade" : "Colour")}</td>
                    <td className="w-14">
                      <input
                        type="color"
                        className="field p-1"
                        aria-label={`Swatch, option ${i + 1}`}
                        value={r.color_hex || "#888888"}
                        onChange={(e) => edit(r.key, { color_hex: e.target.value })}
                      />
                    </td>
                    <td className="w-34">
                      <select className="field px-2" aria-label={`Colour filter, option ${i + 1}`} value={r.color_family} onChange={(e) => edit(r.key, { color_family: e.target.value })}>
                        <option value="">None</option>
                        {FAMILIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td className="w-24">{cell("size", beauty ? "Volume" : "Size")}</td>
                    <td className="w-24">{cell("price", "Price", { type: "number", min: 1, required: true })}</td>
                    <td className="w-24">{cell("compare_at_price", "Old price", { type: "number", min: 1 })}</td>
                    <td className="w-20">{cell("stock", "Stock", { type: "number", min: 0, required: true })}</td>
                    {beauty && <td className="w-28">{cell("batch_no", "Batch")}</td>}
                    {beauty && <td className="w-38">{cell("expires_on", "Expiry date", { type: "date" })}</td>}
                    <td>
                      {rows.length > 1 && (
                        <button type="button" className="link py-2.5" aria-label={`Remove option ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="btn-line mt-2"
          // Copies the last row, since most options differ only in size.
          onClick={() =>
            setRows((rs) => [
              ...rs,
              { ...rs[rs.length - 1], key: Math.max(...rs.map((r) => r.key)) + 1, id: undefined, sku: "", size: "", stock: "0", stock_was: 0 },
            ])
          }
        >
          Add option
        </button>
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-white">
        <div className="wrap flex items-center justify-end gap-5 py-3">
          <p role="status" className={note?.ok ? "text-bottle" : "text-sale"}>
            {note?.text}
          </p>
          <button className="btn shrink-0" disabled={busy !== ""}>
            {busy === "save" ? "Saving…" : "Save product"}
          </button>
        </div>
      </div>
    </form>
  );
}
