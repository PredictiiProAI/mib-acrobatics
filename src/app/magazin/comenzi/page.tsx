import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getMyOrders, markOrderPaid } from "@/lib/shop.server";
import { retrieveCheckoutSession, stripeEnabled } from "@/lib/stripe.server";
import { MyOrders } from "./my-orders";

export const metadata: Metadata = { title: "Comenzile mele" };

/** Fallback for a delayed webhook: confirm the session the member just returned from. */
async function confirmReturn(sessionId: string, userId: string, orders: Awaited<ReturnType<typeof getMyOrders>>) {
  if (!stripeEnabled() || !sessionId.startsWith("cs_")) return null;
  try {
    const session = await retrieveCheckoutSession(sessionId);
    const order = orders.find((o) => o.id === session.client_reference_id && o.user_id === userId);
    if (!order) return null;
    if (session.payment_status === "paid" && !order.paid) await markOrderPaid(order.id, session.id);
    return { orderId: order.id, paid: session.payment_status === "paid" };
  } catch (err) {
    console.error("stripe return", err instanceof Error ? err.message : err);
    return null;
  }
}

export default async function MyOrdersPage({ searchParams }: PageProps<"/magazin/comenzi">) {
  const user = await requireUser("/magazin/comenzi");
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  let orders = await getMyOrders(user.id);

  const sessionId = one(params.session_id);
  const returned = sessionId ? await confirmReturn(sessionId, user.id, orders) : null;
  if (returned?.paid) orders = await getMyOrders(user.id);

  const notice = returned
    ? returned.paid
      ? { tone: "ok" as const, text: "Plata a fost primită. Mulțumim! Te anunțăm când comanda e gata de ridicare." }
      : { tone: "warn" as const, text: "Plata este în curs de confirmare." }
    : one(params.anulat)
      ? { tone: "warn" as const, text: "Plata a fost anulată. Comanda e păstrată: poți încerca din nou cu „Plătește acum” sau o poți anula." }
      : one(params.nou)
        ? one(params.avertisment)
          ? { tone: "warn" as const, text: "Comanda a fost trimisă, dar plata cu cardul nu a putut porni. Încearcă „Plătește acum” sau plătește la club." }
          : { tone: "ok" as const, text: "Comanda a fost trimisă! Te anunțăm când e gata de ridicare de la club." }
        : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-neon-orange">Magazin</p>
          <h1 className="mt-2 font-display text-2xl font-black sm:text-3xl">Comenzile mele</h1>
        </div>
        <ButtonLink href="/magazin" variant="ghost">
          <ArrowLeft className="size-4" /> Înapoi la magazin
        </ButtonLink>
      </div>
      {notice && (
        <p
          role="status"
          className={`rounded-2xl border px-4 py-3 text-sm ${notice.tone === "ok" ? "border-neon-green/40 bg-neon-green/10 text-neon-green" : "border-neon-orange/40 bg-neon-orange/10 text-neon-orange"}`}
        >
          {notice.text}
        </p>
      )}
      <MyOrders orders={orders} cardEnabled={stripeEnabled()} highlight={returned?.orderId ?? one(params.nou) ?? one(params.anulat)} />
    </div>
  );
}
