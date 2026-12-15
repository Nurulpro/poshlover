import type { OrderStatus, PaymentMethod, PaymentStatus } from "./types";

const number = new Intl.NumberFormat("en-IN");
export const taka = (n: number) => `৳${number.format(n)}`;

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
const dayTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Dhaka",
});
export const date = (s: string) => day.format(new Date(s));
export const dateTime = (s: string) => dayTime.format(new Date(s));

/** Today's date in Dhaka, as 2026-12-31. */
export const dhakaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

export const option = (v: { color: string; size: string }) => [v.color, v.size].filter(Boolean).join(", ");

export const STATUS: Record<OrderStatus, string> = {
  pending_payment: "Waiting for payment",
  placed: "Placed",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export const PAYMENT_STATUS: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  paid: "Paid",
  refund_due: "Refund due",
  refunded: "Refunded",
};

export const COURIER: Record<string, string> = {
  in_review: "Booked, waiting for pickup",
  pending: "With the courier",
  hold: "On hold",
  delivered_approval_pending: "Delivered, being confirmed",
  partial_delivered_approval_pending: "Partly delivered, being confirmed",
  cancelled_approval_pending: "Refused, being confirmed",
  unknown_approval_pending: "Unclear, contact Steadfast",
  delivered: "Delivered",
  partial_delivered: "Partly delivered, rest coming back",
  cancelled: "Not delivered, coming back",
  unknown: "Unclear, contact Steadfast",
  exceptional: "Lost or damaged, contact Steadfast",
};

export const METHOD: Record<PaymentMethod, string> = {
  cod: "Cash on delivery",
  bkash: "bKash",
  sslcommerz: "Card or mobile banking",
};
