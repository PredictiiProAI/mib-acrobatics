import type { Database, ShopOrderStatus, ShopPaymentMethod } from "./supabase/database.types";
import { MEDIA_BUCKET, SUPABASE_URL } from "./supabase/env";

export type Product = Database["public"]["Tables"]["shop_products"]["Row"];
export type OrderItem = Database["public"]["Tables"]["shop_order_items"]["Row"];
export type Order = Database["public"]["Tables"]["shop_orders"]["Row"] & { items: OrderItem[] };
export type CartLine = { productId: string; size: string | null; qty: number };

export const SHOP_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];
export const SHOP_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const SHOP_MAX_IMAGES = 6;
export const SIZE_PRESETS = ["XS", "S", "M", "L", "XL", "XXL", "4-6 ani", "6-8 ani", "8-10 ani", "10-12 ani", "12-14 ani"];

export const STATUS_LABEL: Record<ShopOrderStatus, string> = {
  new: "Nouă",
  confirmed: "Confirmată",
  ready: "Gata de ridicare",
  delivered: "Livrată",
  cancelled: "Anulată",
};

export const STATUS_STYLE: Record<ShopOrderStatus, string> = {
  new: "bg-neon-orange/15 text-neon-orange ring-neon-orange/40",
  confirmed: "bg-sky-500/15 text-sky-400 ring-sky-500/40",
  ready: "bg-neon-green/15 text-neon-green ring-neon-green/40",
  delivered: "bg-white/5 text-white/60 ring-white/10",
  cancelled: "bg-red-500/10 text-red-400 ring-red-500/30",
};

export const STATUS_FLOW: ShopOrderStatus[] = ["new", "confirmed", "ready", "delivered"];

export const PAYMENT_LABEL: Record<ShopPaymentMethod, string> = { card: "Card online", club: "La club" };

export const productImage = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;

const ron = new Intl.NumberFormat("ro-RO", { style: "currency", currency: "RON", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const ronDecimals = new Intl.NumberFormat("ro-RO", { style: "currency", currency: "RON", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatPrice = (cents: number) => (cents % 100 ? ronDecimals : ron).format(cents / 100);

const when = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" });
export const formatOrderDate = (iso: string) => when.format(new Date(iso));

export const orderNumber = (id: string) => id.slice(0, 8).toUpperCase();
