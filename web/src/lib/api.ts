import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Category, Listing, Product, Reviews, StoreConfig } from "./types";

const API = process.env.API_URL ?? "http://127.0.0.1:8080";
export const SITE = process.env.SITE_URL ?? "http://localhost:3000";

async function get<T>(path: string): Promise<T | null> {
  const res = await fetch(`${API}/api${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${path} answered ${res.status}`);
  return res.json();
}

async function must<T>(path: string): Promise<T> {
  const value = await get<T>(path);
  if (value === null) throw new Error(`API ${path} not found`);
  return value;
}

// The API refreshes these tags whenever a product or category changes.

export async function getCategories() {
  "use cache";
  cacheLife("hours");
  cacheTag("categories");
  return must<Category[]>("/categories");
}

export async function getProduct(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(`product:${slug}`);
  return get<Product>(`/products/${encodeURIComponent(slug)}`);
}

export async function getReviews(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(`product:${slug}`);
  return must<Reviews>(`/products/${encodeURIComponent(slug)}/reviews`);
}

/** Fixed lists, such as the ones on the home page. */
export async function getShelf(query: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");
  return must<Listing>(`/products?${query}`);
}

export async function getSitemap() {
  "use cache";
  cacheLife("hours");
  cacheTag("products");
  return must<{ products: { slug: string; updated_at: string }[] }>("/sitemap");
}

export async function getConfig() {
  "use cache";
  cacheLife("minutes");
  return must<StoreConfig>("/config");
}

/** Shopper-driven listings have too many combinations to cache, and the search engine is fast. */
export function searchProducts(query: URLSearchParams) {
  return must<Listing>(`/products?${query}`);
}
