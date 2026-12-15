"use client";

import { useParams } from "next/navigation";
import { ProductForm } from "@/components/admin/product-form";
import { useLoad } from "@/components/admin/shell";
import type { Category, Product } from "@/lib/types";

function Edit({ id, categories }: { id: string; categories: Category[] }) {
  const { data, error } = useLoad<Product>(`/admin/products/${id}`);
  if (error) return <p className="text-sale">{error}</p>;
  if (!data) return <p className="text-soft">Loading</p>;
  return <ProductForm product={data} categories={categories} />;
}

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { data: categories, error } = useLoad<Category[]>("/categories");
  if (error) return <p className="text-sale">{error}</p>;
  if (!categories) return <p className="text-soft">Loading</p>;
  return id === "new" ? <ProductForm product={null} categories={categories} /> : <Edit id={id} categories={categories} />;
}
