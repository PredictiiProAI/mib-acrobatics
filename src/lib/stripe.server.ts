import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const SECRET = process.env.STRIPE_SECRET_KEY ?? "";
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "";

export const stripeEnabled = () => SECRET.startsWith("sk_");

type Session = { id: string; url: string | null; payment_status: string; client_reference_id: string | null; amount_total: number | null };

async function stripe<T>(path: string, init?: { method?: string; body?: URLSearchParams }): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: init?.body,
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message ?? `Stripe ${res.status}`);
  return json as T;
}

/** Stripe Checkout session for one order (prices in bani, RON). */
export function createCheckoutSession(opts: {
  orderId: string;
  email: string;
  lines: { name: string; price_cents: number; qty: number }[];
  successUrl: string;
  cancelUrl: string;
}) {
  const body = new URLSearchParams({
    mode: "payment",
    client_reference_id: opts.orderId,
    "metadata[order_id]": opts.orderId,
    "payment_intent_data[metadata][order_id]": opts.orderId,
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
    locale: "ro",
  });
  if (opts.email) body.set("customer_email", opts.email);
  opts.lines.forEach((l, i) => {
    body.set(`line_items[${i}][quantity]`, String(l.qty));
    body.set(`line_items[${i}][price_data][currency]`, "ron");
    body.set(`line_items[${i}][price_data][unit_amount]`, String(l.price_cents));
    body.set(`line_items[${i}][price_data][product_data][name]`, l.name.slice(0, 250));
  });
  return stripe<Session>("checkout/sessions", { method: "POST", body });
}

export const retrieveCheckoutSession = (id: string) => stripe<Session>(`checkout/sessions/${encodeURIComponent(id)}`);

/** Verifies the Stripe-Signature header and returns the parsed event, or null. */
export function verifyWebhook(payload: string, header: string | null): { type: string; data: { object: Session } } | null {
  if (!WEBHOOK_SECRET || !header) return null;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = parts.t;
  const signatures = header
    .split(",")
    .filter((kv) => kv.startsWith("v1="))
    .map((kv) => kv.slice(3));
  if (!t || !signatures.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
  const expected = Buffer.from(createHmac("sha256", WEBHOOK_SECRET).update(`${t}.${payload}`).digest("hex"));
  const ok = signatures.some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  return ok ? JSON.parse(payload) : null;
}
