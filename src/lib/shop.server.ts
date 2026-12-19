import "server-only";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import type { Order, Product } from "./shop";

export type StaffOrder = Order & { buyer: { full_name: string | null; display_name: string | null } | null };

export async function getProducts(): Promise<Product[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shop_products").select("*").order("sort_order").order("created_at", { ascending: false });
  if (error) console.error("getProducts", error.message);
  return data ?? [];
}

export async function getMyOrders(userId: string): Promise<Order[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shop_orders")
    .select("*, items:shop_order_items(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) console.error("getMyOrders", error.message);
  return (data ?? []) as Order[];
}

export async function getAllOrders(): Promise<StaffOrder[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shop_orders")
    .select("*, items:shop_order_items(*), buyer:users(full_name, display_name)")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) console.error("getAllOrders", error.message);
  return (data ?? []) as StaffOrder[];
}

export async function countNewOrders() {
  const supabase = await createClient();
  const { count } = await supabase.from("shop_orders").select("id", { count: "exact", head: true }).eq("status", "new");
  return count ?? 0;
}

/** Marks an order paid after Stripe confirmed the checkout session (service role: members can't set `paid`). */
export async function markOrderPaid(orderId: string, sessionId: string) {
  const admin = createAdminClient();
  if (!admin) {
    console.error("markOrderPaid: SUPABASE_SERVICE_ROLE_KEY missing");
    return false;
  }
  const { error } = await admin
    .from("shop_orders")
    .update({ paid: true, paid_at: new Date().toISOString(), stripe_session_id: sessionId, updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("paid", false);
  if (error) console.error("markOrderPaid", error.message);
  return !error;
}
