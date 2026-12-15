export type Department = "fashion" | "beauty";

export type Category = { id: string; slug: string; name: string; department: Department };

export type Card = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  price: number;
  compare_at_price: number | null;
  has_price_range: boolean;
  in_stock: boolean;
  images: string[];
  rating: number | null;
  review_count: number;
  colors: { name: string; hex: string }[];
};

export type Listing = {
  items: Card[];
  total: number;
  page: number;
  pages: number;
  facets: Record<"brand" | "sizes" | "color_families" | "skin_types" | "category_slug", Record<string, number>>;
  price: { min: number; max: number } | null;
};

export type Variant = {
  id: string;
  sku: string;
  size: string;
  color: string;
  color_hex: string;
  color_family: string;
  price: number;
  compare_at_price: number | null;
  stock: number;
  // Staff only
  batch_no?: string;
  expires_on?: string | null;
};

export type Attributes = {
  material?: string;
  fit?: string;
  care?: string;
  skin_types?: string[];
  ingredients?: string;
  how_to_use?: string;
  tags?: string[];
};

export type Product = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  description: string;
  status: "draft" | "active" | "archived";
  attributes: Attributes;
  rating: number | null;
  review_count: number;
  category: Category;
  images: { key: string; url: string; alt: string; color: string }[];
  variants: Variant[];
};

export type Review = { id: string; name: string; rating: number; body: string; photos: string[]; reply: string; created_at: string };
export type Reviews = { items: Review[]; stars: Record<string, number>; total: number; pages: number };

export type CartLine = {
  variant_id: string;
  name: string;
  slug: string;
  size: string;
  color: string;
  price: number;
  compare_at_price: number | null;
  stock: number;
  image: string;
  qty: number;
};

export type Cart = { lines: CartLine[]; subtotal: number; count: number };

export type User = { id: string; email: string; name: string; phone: string; role: "customer" | "admin" };

export type PaymentMethod = "cod" | "bkash" | "sslcommerz";

export type StoreConfig = {
  payment_methods: PaymentMethod[];
  shipping_dhaka: number;
  shipping_outside: number;
  free_shipping_over: number;
  password_reset: boolean;
  steadfast: boolean;
  pixel_id: string | null;
  shop: { phone: string; email: string; address: string };
};

export type OrderStatus = "pending_payment" | "placed" | "packed" | "shipped" | "delivered" | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "refund_due" | "refunded";

export type Order = {
  number: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  name: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  district: string;
  note: string;
  subtotal: number;
  discount: number;
  coupon_code: string | null;
  shipping: number;
  total: number;
  expires_at: string | null;
  created_at: string;
  phone_verified: boolean;
  courier_id: string | null;
  tracking_code: string | null;
  courier_status: string | null;
  reviewed: string[];
  items: { id: string; product_id: string | null; name: string; slug: string; sku: string; size: string; color: string; image: string; price: number; qty: number }[];
  payments?: {
    provider: string;
    provider_ref: string;
    txn_id: string | null;
    amount: number;
    status: string;
    created_at: string;
    risky: boolean;
  }[];
  messages?: { id: string; channel: "sms" | "email"; body: string; status: "queued" | "sent" | "failed"; created_at: string }[];
};
