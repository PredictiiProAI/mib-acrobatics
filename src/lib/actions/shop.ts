"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { getSessionUser, publicName } from "@/lib/auth";
import { SITE_URL } from "@/lib/club";
import { getStaffGroups } from "@/lib/messages";
import { sendPush } from "@/lib/push.server";
import { isStaff } from "@/lib/roles";
import { formatPrice, orderNumber, SHOP_MAX_IMAGES, type CartLine } from "@/lib/shop";
import { createCheckoutSession, stripeEnabled } from "@/lib/stripe.server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MEDIA_BUCKET } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { ShopOrderStatus, ShopPaymentMethod } from "@/lib/supabase/database.types";
import type { ActionResult } from "./posts";

const DENIED: ActionResult = { ok: false, error: "Doar administratorii pot gestiona magazinul." };

export type ProductInput = {
  id?: string;
  name: string;
  description: string;
  price_cents: number;
  image_paths: string[];
  sizes: string[];
  stock: number | null;
  active: boolean;
};

function revalidateShop() {
  revalidatePath("/magazin");
  revalidatePath("/magazin/comenzi");
  revalidatePath("/dashboard/shop");
  revalidatePath("/dashboard");
}

async function requireStaff() {
  const me = await getSessionUser();
  return me && isStaff(me.role) ? me : null;
}

export async function saveProduct(input: ProductInput): Promise<ActionResult> {
  const me = await requireStaff();
  if (!me) return DENIED;
  const name = String(input.name ?? "").trim().slice(0, 120);
  const price = Math.round(Number(input.price_cents));
  const stock = input.stock === null || input.stock === undefined ? null : Math.max(0, Math.round(Number(input.stock)));
  if (!name) return { ok: false, error: "Completează numele produsului." };
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return { ok: false, error: "Preț invalid." };
  if (stock !== null && !Number.isFinite(stock)) return { ok: false, error: "Stoc invalid." };
  const prefix = `${me.id}/shop/`;
  const images = (input.image_paths ?? []).filter((p) => typeof p === "string" && p.includes("/shop/")).slice(0, SHOP_MAX_IMAGES);
  const sizes = [...new Set((input.sizes ?? []).map((s) => String(s).trim().slice(0, 30)).filter(Boolean))].slice(0, 20);
  const row = {
    name,
    description: String(input.description ?? "").trim().slice(0, 2000) || null,
    price_cents: price,
    image_paths: images,
    sizes,
    stock,
    active: !!input.active,
  };
  const supabase = await createClient();
  if (input.id) {
    const { data: before } = await supabase.from("shop_products").select("image_paths").eq("id", input.id).maybeSingle();
    const { error } = await supabase.from("shop_products").update({ ...row, updated_at: new Date().toISOString() }).eq("id", input.id);
    if (error) {
      console.error("saveProduct update", error.message);
      return { ok: false, error: "Produsul nu a putut fi salvat." };
    }
    const removed = (before?.image_paths ?? []).filter((p) => !images.includes(p));
    if (removed.length) await supabase.storage.from(MEDIA_BUCKET).remove(removed);
  } else {
    if (images.some((p) => !p.startsWith(prefix))) return { ok: false, error: "Imagine invalidă." };
    const { error } = await supabase.from("shop_products").insert(row);
    if (error) {
      console.error("saveProduct insert", error.message);
      return { ok: false, error: error.code === "42P01" ? "Rulează migrarea 0029_shop.sql în Supabase." : "Produsul nu a putut fi salvat." };
    }
  }
  revalidateShop();
  return { ok: true };
}

export async function setProductActive(id: string, active: boolean): Promise<ActionResult> {
  if (!(await requireStaff())) return DENIED;
  const supabase = await createClient();
  const { error } = await supabase.from("shop_products").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: "Produsul nu a putut fi actualizat." };
  revalidateShop();
  return { ok: true };
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  if (!(await requireStaff())) return DENIED;
  const supabase = await createClient();
  const { data } = await supabase.from("shop_products").select("image_paths").eq("id", id).maybeSingle();
  const { error } = await supabase.from("shop_products").delete().eq("id", id);
  if (error) {
    console.error("deleteProduct", error.message);
    return { ok: false, error: "Produsul nu a putut fi șters." };
  }
  if (data?.image_paths.length) await supabase.storage.from(MEDIA_BUCKET).remove(data.image_paths);
  revalidateShop();
  return { ok: true };
}

async function siteOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  return origin && /^https?:\/\//.test(origin) ? origin : SITE_URL;
}

async function checkoutFor(orderId: string, email: string) {
  const supabase = await createClient();
  const { data: items } = await supabase.from("shop_order_items").select("name, size, price_cents, qty").eq("order_id", orderId);
  const origin = await siteOrigin();
  const session = await createCheckoutSession({
    orderId,
    email,
    lines: (items ?? []).map((i) => ({ name: i.size ? `${i.name} (${i.size})` : i.name, price_cents: i.price_cents, qty: i.qty })),
    successUrl: `${origin}/magazin/comenzi?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/magazin/comenzi?anulat=${orderId}`,
  });
  const admin = createAdminClient();
  if (admin) await admin.from("shop_orders").update({ stripe_session_id: session.id }).eq("id", orderId);
  return session.url;
}

export type PlaceOrderResult = { ok: true; orderId: string; checkoutUrl: string | null; warning?: string } | { ok: false; error: string };

export async function placeOrder(lines: CartLine[], method: ShopPaymentMethod, note: string): Promise<PlaceOrderResult> {
  const me = await getSessionUser();
  if (!me) return { ok: false, error: "Autentifică-te ca să comanzi." };
  if (method === "card" && !stripeEnabled()) return { ok: false, error: "Plata cu cardul nu este disponibilă momentan. Alege plata la club." };
  const items = (Array.isArray(lines) ? lines : []).slice(0, 30).map((l) => ({ product_id: String(l.productId), qty: Math.round(Number(l.qty)), size: l.size ? String(l.size) : null }));
  if (!items.length) return { ok: false, error: "Coșul este gol." };

  const supabase = await createClient();
  const { data: orderId, error } = await supabase.rpc("shop_place_order", { p_items: items, p_method: method, p_note: String(note ?? "").slice(0, 500) || null });
  if (error || !orderId) {
    console.error("shop_place_order", error?.message);
    if (error?.code === "PGRST202") return { ok: false, error: "Rulează migrarea 0029_shop.sql în Supabase." };
    return { ok: false, error: error?.code === "P0001" ? error.message : "Comanda nu a putut fi trimisă." };
  }

  const { data: order } = await supabase.from("shop_orders").select("total_cents").eq("id", orderId).maybeSingle();
  after(async () => {
    const { adminIds, coachIds } = await getStaffGroups();
    const to = adminIds.length ? adminIds : coachIds;
    await sendPush(to, {
      title: "Comandă nouă în Magazin",
      body: `${publicName(me)} · ${formatPrice(order?.total_cents ?? 0)} · ${method === "card" ? "card online" : "plată la club"}`,
      url: "/dashboard/shop?tab=comenzi",
      tag: `shop-order-${orderId}`,
    }, { exclude: [me.id] });
  });
  revalidateShop();

  if (method !== "card") return { ok: true, orderId, checkoutUrl: null };
  try {
    return { ok: true, orderId, checkoutUrl: await checkoutFor(orderId, me.email) };
  } catch (err) {
    console.error("stripe checkout", err instanceof Error ? err.message : err);
    return { ok: true, orderId, checkoutUrl: null, warning: "Comanda a fost trimisă, dar plata cu cardul nu a putut porni. Încearcă din „Comenzile mele” sau plătește la club." };
  }
}

export async function payOrder(orderId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const me = await getSessionUser();
  if (!me) return { ok: false, error: "Autentifică-te." };
  if (!stripeEnabled()) return { ok: false, error: "Plata cu cardul nu este disponibilă momentan." };
  const supabase = await createClient();
  const { data: order } = await supabase.from("shop_orders").select("user_id, paid, status, payment_method").eq("id", orderId).maybeSingle();
  if (!order || order.user_id !== me.id) return { ok: false, error: "Comanda nu există." };
  if (order.paid) return { ok: false, error: "Comanda este deja plătită." };
  if (order.status === "cancelled") return { ok: false, error: "Comanda a fost anulată." };
  if (order.payment_method !== "card") return { ok: false, error: "Comanda se plătește la club." };
  try {
    const url = await checkoutFor(orderId, me.email);
    return url ? { ok: true, url } : { ok: false, error: "Plata nu a putut porni." };
  } catch (err) {
    console.error("stripe checkout", err instanceof Error ? err.message : err);
    return { ok: false, error: "Plata nu a putut porni. Încearcă din nou." };
  }
}

export async function cancelMyOrder(orderId: string): Promise<ActionResult> {
  const me = await getSessionUser();
  if (!me) return { ok: false, error: "Autentifică-te." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("shop_set_order_status", { p_order: orderId, p_status: "cancelled" });
  if (error) return { ok: false, error: error.code === "P0001" || error.code === "42501" ? error.message : "Comanda nu a putut fi anulată." };
  revalidateShop();
  return { ok: true };
}

const STATUS_PUSH: Partial<Record<ShopOrderStatus, string>> = {
  confirmed: "Comanda ta a fost confirmată.",
  ready: "Comanda ta este gata de ridicare de la club.",
  delivered: "Comanda ta a fost predată. Mulțumim!",
  cancelled: "Comanda ta a fost anulată. Scrie-ne dacă ai întrebări.",
};

export async function updateOrderStatus(orderId: string, status: ShopOrderStatus): Promise<ActionResult> {
  const me = await requireStaff();
  if (!me) return DENIED;
  const supabase = await createClient();
  const { error } = await supabase.rpc("shop_set_order_status", { p_order: orderId, p_status: status });
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Statusul nu a putut fi schimbat." };
  const body = STATUS_PUSH[status];
  if (body) {
    const { data: order } = await supabase.from("shop_orders").select("user_id").eq("id", orderId).maybeSingle();
    if (order) {
      after(() =>
        sendPush([order.user_id], { title: `Comanda #${orderNumber(orderId)}`, body, url: "/magazin/comenzi", tag: `shop-order-${orderId}` }).then(() => undefined),
      );
    }
  }
  revalidateShop();
  return { ok: true };
}

export async function setOrderPaid(orderId: string, paid: boolean): Promise<ActionResult> {
  if (!(await requireStaff())) return DENIED;
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("shop_orders").update({ paid, paid_at: paid ? now : null, updated_at: now }).eq("id", orderId);
  if (error) {
    console.error("setOrderPaid", error.message);
    return { ok: false, error: "Plata nu a putut fi marcată." };
  }
  revalidateShop();
  return { ok: true };
}

export async function setOrderNote(orderId: string, note: string): Promise<ActionResult> {
  if (!(await requireStaff())) return DENIED;
  const supabase = await createClient();
  const { error } = await supabase
    .from("shop_orders")
    .update({ admin_note: String(note ?? "").trim().slice(0, 500) || null, updated_at: new Date().toISOString() })
    .eq("id", orderId);
  if (error) return { ok: false, error: "Nota nu a putut fi salvată." };
  revalidateShop();
  return { ok: true };
}
