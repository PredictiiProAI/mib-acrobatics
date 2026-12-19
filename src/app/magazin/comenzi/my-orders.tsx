"use client";

import { CreditCard, Loader2, Package, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { ButtonLink } from "@/components/ui";
import { cancelMyOrder, payOrder } from "@/lib/actions/shop";
import { formatOrderDate, formatPrice, orderNumber, PAYMENT_LABEL, STATUS_LABEL, STATUS_STYLE, type Order } from "@/lib/shop";

export function MyOrders({ orders, cardEnabled, highlight }: { orders: Order[]; cardEnabled: boolean; highlight: string | null }) {
  if (!orders.length) {
    return (
      <div className="glass grid place-items-center gap-3 rounded-3xl px-6 py-16 text-center">
        <Package className="size-12 text-neon-orange" />
        <p className="font-display text-lg font-bold">Nicio comandă încă</p>
        <ButtonLink href="/magazin">Vezi produsele</ButtonLink>
      </div>
    );
  }
  return (
    <ul className="space-y-3" data-testid="my-orders">
      {orders.map((o) => (
        <OrderCard key={o.id} order={o} cardEnabled={cardEnabled} highlight={o.id === highlight} />
      ))}
    </ul>
  );
}

function OrderCard({ order: o, cardEnabled, highlight }: { order: Order; cardEnabled: boolean; highlight: boolean }) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const canPay = o.payment_method === "card" && !o.paid && o.status !== "cancelled" && cardEnabled;
  const canCancel = o.status === "new" && !o.paid;

  const pay = () =>
    startTransition(async () => {
      setError(null);
      const r = await payOrder(o.id);
      if (!r.ok) return setError(r.error);
      window.location.assign(r.url);
    });
  const cancel = async () => {
    if (!(await confirm({ title: `Anulezi comanda #${orderNumber(o.id)}?`, description: "Produsele revin în stoc.", confirmLabel: "Anulează comanda", cancelLabel: "Înapoi" }))) return;
    startTransition(async () => {
      setError(null);
      const r = await cancelMyOrder(o.id);
      if (!r.ok) return setError(r.error ?? "A apărut o eroare.");
      router.refresh();
    });
  };

  return (
    <li className={`rounded-2xl border bg-surface p-4 shadow-card sm:p-5 ${highlight ? "border-neon-orange/70" : "border-white/10"}`} data-testid="order-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-display font-black">Comanda #{orderNumber(o.id)}</p>
          <p className="text-xs text-white/50">{formatOrderDate(o.created_at)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {o.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3">
            <span className="min-w-0 text-white/80">
              {i.qty} × {i.name}
              {i.size && <span className="text-white/50"> · {i.size}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-white/60">{formatPrice(i.price_cents * i.qty)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
        <span className="text-xs text-white/60">
          {PAYMENT_LABEL[o.payment_method]} · <span className={o.paid ? "font-bold text-neon-green" : "text-neon-orange"}>{o.paid ? "Plătită" : "Neplătită"}</span>
        </span>
        <span className="font-display text-lg font-black text-neon-orange">{formatPrice(o.total_cents)}</span>
      </div>
      {o.admin_note && <p className="mt-2 rounded-xl bg-white/5 px-3 py-2 text-xs text-white/70">Mesaj de la club: {o.admin_note}</p>}
      {(canPay || canCancel) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canPay && (
            <button type="button" onClick={pay} disabled={pending} className="inline-flex items-center gap-2 rounded-xl bg-neon-orange px-4 py-2 text-sm font-bold text-onaccent shadow-neon hover:brightness-110 disabled:opacity-40">
              {pending ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />} Plătește acum
            </button>
          )}
          {canCancel && (
            <button type="button" onClick={cancel} disabled={pending} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-white/70 hover:border-red-400/50 hover:text-red-300 disabled:opacity-40">
              <X className="size-4" /> Anulează
            </button>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      {dialog}
    </li>
  );
}
