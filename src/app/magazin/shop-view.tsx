"use client";

import { Banknote, CreditCard, Loader2, Minus, Plus, ShoppingBag, ShoppingCart, Trash2 } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { Sheet } from "@/components/sheet";
import { placeOrder } from "@/lib/actions/shop";
import { formatPrice, productImage, type CartLine, type Product } from "@/lib/shop";
import type { ShopPaymentMethod } from "@/lib/supabase/database.types";

const CART_KEY = "mib-cart";
const keyOf = (l: Pick<CartLine, "productId" | "size">) => `${l.productId}|${l.size ?? ""}`;

const EMPTY = "[]";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(CART_KEY, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CART_KEY, cb);
  };
};
const readCart = () => localStorage.getItem(CART_KEY) ?? EMPTY;
function parseCart(raw: string): CartLine[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function useCart(products: Product[]) {
  const raw = useSyncExternalStore(subscribe, readCart, () => EMPTY);
  const lines = useMemo(() => parseCart(raw), [raw]);
  const setLines = useCallback((update: (prev: CartLine[]) => CartLine[]) => {
    localStorage.setItem(CART_KEY, JSON.stringify(update(parseCart(readCart()))));
    window.dispatchEvent(new Event(CART_KEY));
  }, []);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const valid = lines.filter((l) => {
    const p = byId.get(l.productId);
    return p && (p.sizes.length ? !!l.size && p.sizes.includes(l.size) : !l.size);
  });
  const count = valid.reduce((n, l) => n + l.qty, 0);
  const total = valid.reduce((n, l) => n + (byId.get(l.productId)?.price_cents ?? 0) * l.qty, 0);
  const inCart = (productId: string) => valid.filter((l) => l.productId === productId).reduce((n, l) => n + l.qty, 0);

  const setQty = (line: Pick<CartLine, "productId" | "size">, qty: number) =>
    setLines((prev) => (qty > 0 ? prev.map((l) => (keyOf(l) === keyOf(line) ? { ...l, qty } : l)) : prev.filter((l) => keyOf(l) !== keyOf(line))));
  const add = (line: CartLine) =>
    setLines((prev) => {
      const existing = prev.find((l) => keyOf(l) === keyOf(line));
      return existing ? prev.map((l) => (l === existing ? { ...l, qty: l.qty + line.qty } : l)) : [...prev, line];
    });
  const clear = () => setLines(() => []);
  return { lines: valid, byId, count, total, inCart, setQty, add, clear };
}

const stockLeft = (p: Product, inCart: number) => (p.stock === null ? Infinity : p.stock - inCart);

export function ShopView({ products, cardEnabled }: { products: Product[]; cardEnabled: boolean }) {
  const cart = useCart(products);
  const [open, setOpen] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  if (!products.length) {
    return (
      <div className="glass grid place-items-center gap-3 rounded-3xl px-6 py-16 text-center">
        <ShoppingBag className="size-12 text-neon-orange" />
        <p className="font-display text-lg font-bold">Magazinul se pregătește</p>
        <p className="max-w-sm text-sm text-white/60">Produsele clubului apar aici în curând.</p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4" data-testid="product-grid">
        {products.map((p) => {
          const soldOut = p.stock !== null && p.stock <= 0;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setOpen(p)}
              data-testid="product-card"
              className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface text-left shadow-card transition hover:-translate-y-0.5 hover:border-neon-orange/70 active:scale-[0.98]"
            >
              <span className="relative aspect-square w-full overflow-hidden bg-black/40">
                {p.image_paths[0] ? (
                  <Image src={productImage(p.image_paths[0])} alt={p.name} fill sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" className={`object-cover transition duration-500 group-hover:scale-105 ${soldOut ? "opacity-40 grayscale" : ""}`} />
                ) : (
                  <span className="grid size-full place-items-center text-neon-orange/50">
                    <ShoppingBag className="size-10" />
                  </span>
                )}
                {soldOut && <span className="theme-dark absolute left-2 top-2 rounded-full bg-black/80 px-2 py-0.5 text-[11px] font-bold text-white">Stoc epuizat</span>}
                {cart.inCart(p.id) > 0 && (
                  <span className="absolute right-2 top-2 grid min-w-6 place-items-center rounded-full bg-neon-green px-1.5 text-xs font-black leading-6 text-onaccent">{cart.inCart(p.id)}</span>
                )}
              </span>
              <span className="flex flex-1 flex-col gap-1 p-3">
                <span className="line-clamp-2 text-sm font-bold leading-tight sm:text-base">{p.name}</span>
                <span className="mt-auto font-display text-lg font-black text-neon-orange">{formatPrice(p.price_cents)}</span>
              </span>
            </button>
          );
        })}
      </div>

      {cart.count > 0 && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          data-testid="cart-button"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-20 inline-flex items-center gap-2 rounded-full bg-neon-orange px-5 py-3 font-bold text-onaccent shadow-neon transition hover:brightness-110 active:scale-95 md:bottom-6"
        >
          <ShoppingCart className="size-5" />
          Coș ({cart.count}) · {formatPrice(cart.total)}
        </button>
      )}

      {open && (
        <ProductSheet
          product={open}
          inCart={cart.inCart(open.id)}
          onAdd={(line) => {
            cart.add(line);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {cartOpen && <CartSheet cart={cart} cardEnabled={cardEnabled} onClose={() => setCartOpen(false)} />}
    </>
  );
}

function ProductSheet({ product: p, inCart, onAdd, onClose }: { product: Product; inCart: number; onAdd: (l: CartLine) => void; onClose: () => void }) {
  const [img, setImg] = useState(0);
  const [size, setSize] = useState<string | null>(p.sizes.length === 1 ? p.sizes[0] : null);
  const [qty, setQty] = useState(1);
  const left = stockLeft(p, inCart);
  const needsSize = p.sizes.length > 0 && !size;
  const canAdd = left >= qty && !needsSize;

  return (
    <Sheet title={p.name} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-black/40">
            {p.image_paths[img] ? (
              <Image src={productImage(p.image_paths[img])} alt={p.name} fill sizes="(min-width: 640px) 320px, 100vw" className="object-cover" priority />
            ) : (
              <span className="grid size-full place-items-center text-neon-orange/50">
                <ShoppingBag className="size-14" />
              </span>
            )}
          </div>
          {p.image_paths.length > 1 && (
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {p.image_paths.map((path, i) => (
                <button
                  key={path}
                  type="button"
                  onClick={() => setImg(i)}
                  aria-label={`Fotografia ${i + 1}`}
                  className={`relative size-14 shrink-0 overflow-hidden rounded-xl ring-2 ${i === img ? "ring-neon-orange" : "ring-transparent opacity-60"}`}
                >
                  <Image src={productImage(path)} alt="" fill sizes="56px" className="object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <p className="font-display text-3xl font-black text-neon-orange">{formatPrice(p.price_cents)}</p>
          {p.description && <p className="whitespace-pre-line text-sm text-white/70">{p.description}</p>}

          {p.sizes.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/50">Mărime</p>
              <div className="flex flex-wrap gap-2">
                {p.sizes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSize(s)}
                    aria-pressed={size === s}
                    className={`min-w-11 rounded-xl border px-3 py-2 text-sm font-bold transition ${size === s ? "border-neon-orange bg-neon-orange text-onaccent" : "border-white/15 hover:border-neon-orange/60"}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/50">Cantitate</p>
            <Stepper value={qty} onChange={setQty} max={Math.min(left, 20)} />
          </div>

          {p.stock !== null && <p className={`text-xs ${left > 0 ? "text-white/50" : "text-red-400"}`}>{left > 0 ? `${left} în stoc` : "Stoc epuizat"}</p>}

          <button
            type="button"
            disabled={!canAdd}
            onClick={() => onAdd({ productId: p.id, size: p.sizes.length ? size : null, qty })}
            className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-neon-orange px-5 py-3 font-bold text-onaccent shadow-neon transition hover:brightness-110 disabled:opacity-40"
          >
            <ShoppingCart className="size-5" />
            {left <= 0 ? "Stoc epuizat" : needsSize ? "Alege mărimea" : `Adaugă în coș · ${formatPrice(p.price_cents * qty)}`}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function Stepper({ value, onChange, max }: { value: number; onChange: (n: number) => void; max: number }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-white/15">
      <button type="button" aria-label="Mai puțin" onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} className="grid size-9 place-items-center disabled:opacity-30">
        <Minus className="size-4" />
      </button>
      <span className="w-8 text-center font-bold tabular-nums">{value}</span>
      <button type="button" aria-label="Mai mult" onClick={() => onChange(value + 1)} disabled={value >= max} className="grid size-9 place-items-center disabled:opacity-30">
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function CartSheet({ cart, cardEnabled, onClose }: { cart: ReturnType<typeof useCart>; cardEnabled: boolean; onClose: () => void }) {
  const router = useRouter();
  const [method, setMethod] = useState<ShopPaymentMethod>(cardEnabled ? "card" : "club");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [redirecting, setRedirecting] = useState(false);

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const result = await placeOrder(cart.lines, method, note);
      if (!result.ok) return setError(result.error);
      cart.clear();
      if (result.checkoutUrl) {
        setRedirecting(true);
        window.location.assign(result.checkoutUrl);
        return;
      }
      const q = new URLSearchParams({ nou: result.orderId, ...(result.warning ? { avertisment: "1" } : {}) });
      router.push(`/magazin/comenzi?${q}`);
    });

  const methods: { id: ShopPaymentMethod; label: string; desc: string; icon: typeof CreditCard; disabled?: boolean }[] = [
    { id: "card", label: "Card online", desc: cardEnabled ? "Plătești acum, securizat prin Stripe." : "Indisponibil momentan.", icon: CreditCard, disabled: !cardEnabled },
    { id: "club", label: "Plată la club", desc: "Plătești numerar sau card când ridici comanda.", icon: Banknote },
  ];

  return (
    <Sheet title="Coșul tău" onClose={onClose}>
      {!cart.lines.length ? (
        <p className="py-8 text-center text-sm text-white/60">Coșul este gol.</p>
      ) : (
        <div className="space-y-5">
          <ul className="divide-y divide-white/10" data-testid="cart-lines">
            {cart.lines.map((l) => {
              const p = cart.byId.get(l.productId)!;
              const max = Math.min(20, p.stock === null ? Infinity : p.stock - cart.inCart(p.id) + l.qty);
              return (
                <li key={keyOf(l)} className="flex items-center gap-3 py-3">
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-black/40">
                    {p.image_paths[0] && <Image src={productImage(p.image_paths[0])} alt="" fill sizes="56px" className="object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{p.name}</span>
                    <span className="block text-xs text-white/50">
                      {l.size && `Mărime ${l.size} · `}
                      {formatPrice(p.price_cents * l.qty)}
                    </span>
                    <span className="mt-1 inline-flex items-center gap-2">
                      <Stepper value={l.qty} onChange={(n) => cart.setQty(l, n)} max={max} />
                    </span>
                  </span>
                  <button type="button" aria-label="Scoate din coș" onClick={() => cart.setQty(l, 0)} className="grid size-9 place-items-center rounded-xl text-white/50 hover:bg-red-500/10 hover:text-red-400">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>

          <fieldset>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/50">Plata</legend>
            <div className="grid gap-2">
              {methods.map(({ id, label, desc, icon: Icon, disabled }) => (
                <label
                  key={id}
                  className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition ${method === id ? "border-neon-orange bg-neon-orange/10" : "border-white/10 hover:border-white/25"} ${disabled ? "pointer-events-none opacity-40" : ""}`}
                >
                  <input type="radio" name="payment" value={id} checked={method === id} disabled={disabled} onChange={() => setMethod(id)} className="sr-only" />
                  <Icon className={`size-6 shrink-0 ${method === id ? "text-neon-orange" : "text-white/50"}`} />
                  <span>
                    <span className="block text-sm font-bold">{label}</span>
                    <span className="block text-xs text-white/50">{desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-white/50">Mențiuni (opțional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Ex: pentru copilul meu din grupa de marți"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-[15px] outline-none placeholder:text-white/30 focus:border-neon-orange/70"
            />
          </label>

          {error && <p className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

          <div className="flex items-center justify-between">
            <span className="text-sm text-white/60">Total</span>
            <span className="font-display text-2xl font-black text-neon-orange" data-testid="cart-total">{formatPrice(cart.total)}</span>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={pending || redirecting}
            data-testid="place-order"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-neon-orange px-5 py-3 font-bold text-onaccent shadow-neon transition hover:brightness-110 disabled:opacity-40"
          >
            {pending || redirecting ? <Loader2 className="size-5 animate-spin" /> : method === "card" ? <CreditCard className="size-5" /> : <ShoppingBag className="size-5" />}
            {redirecting ? "Te ducem la plată…" : method === "card" ? "Plătește cu cardul" : "Trimite comanda"}
          </button>
          <p className="text-center text-xs text-white/40">Ridici comanda de la club. Primești notificare când e gata.</p>
        </div>
      )}
    </Sheet>
  );
}
