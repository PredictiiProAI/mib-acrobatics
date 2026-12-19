"use client";

import { Check, Eye, EyeOff, ImagePlus, Loader2, MessageSquare, Package, Pencil, Plus, Search, ShoppingBag, Star, Trash2, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { Sheet } from "@/components/sheet";
import { deleteProduct, saveProduct, setOrderNote, setOrderPaid, setProductActive, updateOrderStatus } from "@/lib/actions/shop";
import { extensionFor, formatBytes } from "@/lib/media";
import {
  formatOrderDate,
  formatPrice,
  orderNumber,
  PAYMENT_LABEL,
  productImage,
  SHOP_IMAGE_MAX_BYTES,
  SHOP_IMAGE_MIME,
  SHOP_MAX_IMAGES,
  SIZE_PRESETS,
  STATUS_FLOW,
  STATUS_LABEL,
  STATUS_STYLE,
  type Product,
} from "@/lib/shop";
import type { StaffOrder } from "@/lib/shop.server";
import { createClient } from "@/lib/supabase/client";
import type { ShopOrderStatus } from "@/lib/supabase/database.types";
import { MEDIA_BUCKET } from "@/lib/supabase/env";

const field = "w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-[15px] outline-none placeholder:text-white/30 focus:border-neon-orange/70";
const label = "mb-1.5 block text-xs font-semibold uppercase tracking-wider text-white/50";
const primaryBtn = "inline-flex items-center justify-center gap-2 rounded-xl bg-neon-orange px-5 py-3 font-bold text-onaccent shadow-neon transition hover:brightness-110 disabled:opacity-40";
const iconBtn = "grid size-9 place-items-center rounded-xl text-white/60 transition hover:bg-white/5 hover:text-white disabled:opacity-30";

type Result = { ok: boolean; error?: string };

function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<Result>, onOk?: () => void) =>
    startTransition(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "A apărut o eroare.");
      onOk?.();
      router.refresh();
    });
  return { pending, error, run };
}

export function ShopAdmin({ userId, products, orders, initialTab }: { userId: string; products: Product[]; orders: StaffOrder[]; initialTab: "products" | "orders" }) {
  const [tab, setTab] = useState(initialTab);
  const newCount = orders.filter((o) => o.status === "new").length;
  const tabs = [
    { id: "products" as const, label: `Produse (${products.length})`, icon: ShoppingBag },
    { id: "orders" as const, label: "Comenzi", icon: Package, badge: newCount },
  ];
  return (
    <>
      <div role="tablist" className="inline-flex rounded-2xl border border-white/10 bg-surface p-1">
        {tabs.map(({ id, label: text, icon: Icon, badge }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              window.history.replaceState(null, "", id === "orders" ? "?tab=comenzi" : "?");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${tab === id ? "bg-neon-orange text-onaccent" : "text-white/70 hover:text-white"}`}
          >
            <Icon className="size-4" /> {text}
            {!!badge && <span className={`grid min-w-5 place-items-center rounded-full px-1 text-[11px] leading-5 ${tab === id ? "bg-black/25" : "bg-neon-orange text-onaccent"}`}>{badge}</span>}
          </button>
        ))}
      </div>
      {tab === "products" ? <Products userId={userId} products={products} /> : <Orders orders={orders} />}
    </>
  );
}

/* ---------------------------------------------------------------- Products */

function Products({ userId, products }: { userId: string; products: Product[] }) {
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [confirm, dialog] = useConfirm();
  const { pending, error, run } = useRun();

  const remove = async (p: Product) => {
    if (!(await confirm({ title: `Ștergi „${p.name}”?`, description: "Produsul și pozele lui dispar definitiv. Comenzile existente rămân. Dacă vrei doar să nu mai apară, apasă „Ascunde”.", confirmLabel: "Șterge" }))) return;
    run(() => deleteProduct(p.id));
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/60">Prima poză apare în catalog. Produsele ascunse nu se văd la membri.</p>
        <button type="button" className={primaryBtn} onClick={() => setEditing("new")} data-testid="new-product">
          <Plus className="size-5" /> Produs nou
        </button>
      </div>
      {error && <p className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {!products.length ? (
        <div className="glass grid place-items-center gap-3 rounded-3xl px-6 py-14 text-center">
          <ShoppingBag className="size-12 text-neon-orange" />
          <p className="font-display text-lg font-bold">Niciun produs încă</p>
          <p className="max-w-sm text-sm text-white/60">Apasă „Produs nou”, încarcă poze și setează prețul.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="admin-products">
          {products.map((p) => (
            <li key={p.id} className={`flex gap-3 rounded-2xl border border-white/10 bg-surface p-3 shadow-card ${p.active ? "" : "opacity-60"}`}>
              <button type="button" onClick={() => setEditing(p)} className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-black/40" aria-label={`Editează ${p.name}`}>
                {p.image_paths[0] ? <Image src={productImage(p.image_paths[0])} alt="" fill sizes="80px" className="object-cover" /> : <ShoppingBag className="m-auto size-8 text-neon-orange/50" />}
              </button>
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate font-bold">{p.name}</p>
                <p className="font-display font-black text-neon-orange">{formatPrice(p.price_cents)}</p>
                <p className="truncate text-xs text-white/50">
                  {p.stock === null ? "Stoc nelimitat" : p.stock > 0 ? `${p.stock} în stoc` : <span className="text-red-400">Stoc epuizat</span>}
                  {p.sizes.length > 0 && ` · ${p.sizes.join(", ")}`}
                </p>
                <div className="mt-auto flex items-center gap-1 pt-1">
                  {!p.active && <span className="mr-auto rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/70">Ascuns</span>}
                  <span className="ml-auto" />
                  <button type="button" className={iconBtn} disabled={pending} onClick={() => run(() => setProductActive(p.id, !p.active))} aria-label={p.active ? "Ascunde" : "Afișează"} title={p.active ? "Ascunde" : "Afișează"}>
                    {p.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                  <button type="button" className={iconBtn} onClick={() => setEditing(p)} aria-label="Editează" title="Editează">
                    <Pencil className="size-4" />
                  </button>
                  <button type="button" className={`${iconBtn} hover:!bg-red-500/10 hover:!text-red-400`} disabled={pending} onClick={() => remove(p)} aria-label="Șterge" title="Șterge">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <ProductEditor userId={userId} product={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {dialog}
    </section>
  );
}

const toLei = (cents: number) => (cents / 100).toString().replace(".", ",");
const parseLei = (s: string) => Math.round(Number(s.replace(/\s/g, "").replace(",", ".")) * 100);

function ProductEditor({ userId, product, onClose }: { userId: string; product: Product | null; onClose: () => void }) {
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState(product ? toLei(product.price_cents) : "");
  const [images, setImages] = useState<string[]>(product?.image_paths ?? []);
  const [sizes, setSizes] = useState<string[]>(product?.sizes ?? []);
  const [customSize, setCustomSize] = useState("");
  const [unlimited, setUnlimited] = useState(product ? product.stock === null : true);
  const [stock, setStock] = useState(product?.stock?.toString() ?? "10");
  const [active, setActive] = useState(product?.active ?? true);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploaded = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const { pending, error, run } = useRun();

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploadError(null);
    const room = SHOP_MAX_IMAGES - images.length;
    const list = [...files].slice(0, room);
    if (files.length > room) setUploadError(`Maxim ${SHOP_MAX_IMAGES} poze pe produs.`);
    const supabase = createClient();
    for (const file of list) {
      if (!SHOP_IMAGE_MIME.includes(file.type)) {
        setUploadError(`${file.name}: doar JPG, PNG sau WEBP.`);
        continue;
      }
      if (file.size > SHOP_IMAGE_MAX_BYTES) {
        setUploadError(`${file.name}: depășește ${formatBytes(SHOP_IMAGE_MAX_BYTES)}.`);
        continue;
      }
      setUploading((n) => n + 1);
      const path = `${userId}/shop/${Date.now()}-${crypto.randomUUID()}.${extensionFor(file.type)}`;
      const { error: err } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
      setUploading((n) => n - 1);
      if (err) {
        setUploadError(`${file.name}: încărcarea a eșuat.`);
        continue;
      }
      uploaded.current.push(path);
      setImages((prev) => [...prev, path]);
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  const discardUploads = (keep: string[]) => {
    const orphans = uploaded.current.filter((p) => !keep.includes(p));
    if (orphans.length) void createClient().storage.from(MEDIA_BUCKET).remove(orphans);
    uploaded.current = [];
  };

  const close = () => {
    discardUploads(product?.image_paths ?? []);
    onClose();
  };

  const toggleSize = (s: string) => setSizes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  const addCustom = () => {
    const s = customSize.trim();
    if (s && !sizes.includes(s)) setSizes((prev) => [...prev, s]);
    setCustomSize("");
  };

  const cents = parseLei(price);
  const stockN = Math.round(Number(stock));
  const invalid = !name.trim() ? "Completează numele." : !price.trim() || !Number.isFinite(cents) || cents < 0 ? "Completează un preț valid." : !unlimited && (!Number.isFinite(stockN) || stockN < 0) ? "Stoc invalid." : null;

  const save = () =>
    run(
      () =>
        saveProduct({
          id: product?.id,
          name,
          description,
          price_cents: cents,
          image_paths: images,
          sizes,
          stock: unlimited ? null : stockN,
          active,
        }),
      () => {
        discardUploads(images);
        onClose();
      },
    );

  return (
    <Sheet title={product ? "Editează produsul" : "Produs nou"} onClose={close} wide>
      <div className="space-y-5" data-testid="product-editor">
        <div>
          <span className={label}>Poze ({images.length}/{SHOP_MAX_IMAGES})</span>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {images.map((path, i) => (
              <div key={path} className={`group relative aspect-square overflow-hidden rounded-xl bg-black/40 ring-2 ${i === 0 ? "ring-neon-orange" : "ring-transparent"}`}>
                <Image src={productImage(path)} alt={`Poza ${i + 1}`} fill sizes="160px" className="object-cover" />
                {i === 0 && <span className="absolute left-1 top-1 rounded-full bg-neon-orange px-2 py-0.5 text-[10px] font-black text-onaccent">Principală</span>}
                <div className="theme-dark absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/80 to-transparent p-1">
                  {i > 0 && (
                    <button type="button" onClick={() => setImages((prev) => [path, ...prev.filter((p) => p !== path)])} aria-label="Fă principală" title="Fă principală" className="grid size-7 place-items-center rounded-lg bg-black/60 text-white hover:text-neon-orange">
                      <Star className="size-4" />
                    </button>
                  )}
                  <button type="button" onClick={() => setImages((prev) => prev.filter((p) => p !== path))} aria-label="Scoate poza" title="Scoate poza" className="grid size-7 place-items-center rounded-lg bg-black/60 text-white hover:text-red-400">
                    <X className="size-4" />
                  </button>
                </div>
              </div>
            ))}
            {images.length < SHOP_MAX_IMAGES && (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={uploading > 0}
                className="grid aspect-square place-items-center rounded-xl border-2 border-dashed border-white/15 text-white/50 transition hover:border-neon-orange/60 hover:text-neon-orange disabled:opacity-50"
              >
                <span className="grid place-items-center gap-1 text-xs font-semibold">
                  {uploading > 0 ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
                  {uploading > 0 ? "Se încarcă…" : "Adaugă poze"}
                </span>
              </button>
            )}
          </div>
          <input ref={fileInput} type="file" accept={SHOP_IMAGE_MIME.join(",")} multiple hidden onChange={(e) => upload(e.target.files)} data-testid="product-images" />
          {uploadError && <p className="mt-2 text-sm text-red-300">{uploadError}</p>}
        </div>

        <label className="block">
          <span className={label}>Nume produs</span>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex: Tricou MIB Acrobatics" />
        </label>

        <label className="block">
          <span className={label}>Descriere</span>
          <textarea className={field} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Material, culoare, detalii…" />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={label}>Preț (lei)</span>
            <input className={field} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Ex: 89,90" />
          </label>
          <div>
            <span className={label}>Stoc</span>
            <div className="flex items-center gap-3">
              <input className={`${field} ${unlimited ? "opacity-40" : ""}`} value={unlimited ? "" : stock} disabled={unlimited} onChange={(e) => setStock(e.target.value)} inputMode="numeric" placeholder="∞" aria-label="Bucăți în stoc" />
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} className="size-4 accent-[#ff6a00]" /> Nelimitat
              </label>
            </div>
          </div>
        </div>

        <div>
          <span className={label}>Mărimi (opțional)</span>
          <div className="flex flex-wrap gap-2">
            {[...SIZE_PRESETS, ...sizes.filter((s) => !SIZE_PRESETS.includes(s))].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => toggleSize(s)}
                aria-pressed={sizes.includes(s)}
                className={`rounded-xl border px-3 py-1.5 text-sm font-bold transition ${sizes.includes(s) ? "border-neon-orange bg-neon-orange text-onaccent" : "border-white/15 text-white/70 hover:border-neon-orange/60"}`}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              className={field}
              value={customSize}
              onChange={(e) => setCustomSize(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustom())}
              maxLength={30}
              placeholder="Altă mărime, ex: 38"
            />
            <button type="button" onClick={addCustom} disabled={!customSize.trim()} className="shrink-0 rounded-xl border border-white/15 px-4 text-sm font-bold hover:border-neon-orange/60 disabled:opacity-40">
              Adaugă
            </button>
          </div>
          <p className="mt-1.5 text-xs text-white/40">Fără mărimi selectate, produsul se comandă direct.</p>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 p-3">
          <span>
            <span className="block text-sm font-bold">Vizibil în magazin</span>
            <span className="block text-xs text-white/50">Debifează ca să-l ascunzi fără să-l ștergi.</span>
          </span>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-5 accent-[#ff6a00]" />
        </label>

        {(error || (invalid && name)) && <p className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{error ?? invalid}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={close} className="rounded-xl border border-white/10 px-5 py-3 text-sm font-semibold text-white/80 hover:border-white/25">
            Renunță
          </button>
          <button type="button" className={primaryBtn} disabled={!!invalid || pending || uploading > 0} onClick={save} data-testid="save-product">
            {pending ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />} Salvează produsul
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Orders */

type Filter = "open" | "all" | ShopOrderStatus;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "open", label: "Active" },
  { id: "new", label: STATUS_LABEL.new },
  { id: "confirmed", label: STATUS_LABEL.confirmed },
  { id: "ready", label: STATUS_LABEL.ready },
  { id: "delivered", label: STATUS_LABEL.delivered },
  { id: "cancelled", label: STATUS_LABEL.cancelled },
  { id: "all", label: "Toate" },
];
const OPEN: ShopOrderStatus[] = ["new", "confirmed", "ready"];
const buyerName = (o: StaffOrder) => o.buyer?.display_name || o.buyer?.full_name || "Membru";

function Orders({ orders }: { orders: StaffOrder[] }) {
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const c: Partial<Record<Filter, number>> = { all: orders.length, open: orders.filter((o) => OPEN.includes(o.status)).length };
    for (const o of orders) c[o.status] = (c[o.status] ?? 0) + 1;
    return c;
  }, [orders]);
  const q = query.trim().toLowerCase();
  const shown = orders.filter(
    (o) =>
      (filter === "all" || (filter === "open" ? OPEN.includes(o.status) : o.status === filter)) &&
      (!q || buyerName(o).toLowerCase().includes(q) || orderNumber(o.id).toLowerCase().includes(q) || o.items.some((i) => i.name.toLowerCase().includes(q))),
  );
  const unpaidOpen = orders.filter((o) => OPEN.includes(o.status) && !o.paid).reduce((n, o) => n + o.total_cents, 0);

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Comenzi noi", value: String(counts.new ?? 0) },
          { label: "Active", value: String(counts.open ?? 0) },
          { label: "De încasat", value: formatPrice(unpaidOpen) },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-white/5 bg-surface px-3 py-3 shadow-card">
            <p className="truncate text-xs text-white/50">{s.label}</p>
            <p className="mt-1 truncate font-display text-lg font-black text-neon-orange sm:text-2xl">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/40" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Caută nume, produs sau nr." className={`${field} !py-2.5 pl-9`} />
        </div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${filter === f.id ? "border-neon-orange bg-neon-orange text-onaccent" : "border-white/15 text-white/70 hover:border-neon-orange/60"}`}
            >
              {f.label} {counts[f.id] ? `(${counts[f.id]})` : ""}
            </button>
          ))}
        </div>
      </div>

      {!shown.length ? (
        <p className="glass rounded-3xl px-6 py-12 text-center text-sm text-white/60">Nicio comandă aici.</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" data-testid="admin-orders">
          {shown.map((o) => (
            <AdminOrder key={o.id} order={o} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AdminOrder({ order: o }: { order: StaffOrder }) {
  const { pending, error, run } = useRun();
  const [confirm, dialog] = useConfirm();
  const [note, setNote] = useState(o.admin_note ?? "");
  const idx = STATUS_FLOW.indexOf(o.status);
  const next = idx >= 0 && idx < STATUS_FLOW.length - 1 ? STATUS_FLOW[idx + 1] : null;
  const closed = o.status === "cancelled" || o.status === "delivered";

  const cancel = async () => {
    if (!(await confirm({ title: `Anulezi comanda #${orderNumber(o.id)}?`, description: o.paid ? "Comanda e plătită: returnează banii separat (din Stripe sau la club). Produsele revin în stoc." : "Produsele revin în stoc și membrul primește notificare.", confirmLabel: "Anulează comanda", cancelLabel: "Înapoi" }))) return;
    run(() => updateOrderStatus(o.id, "cancelled"));
  };

  return (
    <li className={`flex flex-col rounded-2xl border bg-surface p-4 shadow-card ${o.status === "new" ? "border-neon-orange/60" : "border-white/10"}`} data-testid="admin-order">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-bold">{buyerName(o)}</p>
          <p className="text-xs text-white/50">
            #{orderNumber(o.id)} · {formatOrderDate(o.created_at)}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
      </div>

      <ul className="mt-3 space-y-1 text-sm">
        {o.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3">
            <span className="min-w-0 text-white/80">
              <span className="font-bold">{i.qty} ×</span> {i.name}
              {i.size && <span className="ml-1 rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-bold">{i.size}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-white/60">{formatPrice(i.price_cents * i.qty)}</span>
          </li>
        ))}
      </ul>
      {o.note && <p className="mt-2 rounded-xl bg-white/5 px-3 py-2 text-xs text-white/70">„{o.note}”</p>}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
        <span className="text-xs text-white/60">{PAYMENT_LABEL[o.payment_method]}</span>
        <span className="font-display text-lg font-black text-neon-orange">{formatPrice(o.total_cents)}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending || o.status === "cancelled" || (o.payment_method === "card" && o.paid)}
          onClick={() => run(() => setOrderPaid(o.id, !o.paid))}
          title={o.payment_method === "card" && o.paid ? "Plătită online prin Stripe" : o.paid ? "Marchează neplătită" : "Marchează plătită"}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ring-1 transition disabled:cursor-default ${o.paid ? "bg-neon-green/15 text-neon-green ring-neon-green/40" : "text-neon-orange ring-neon-orange/40 hover:bg-neon-orange/10"}`}
        >
          {o.paid ? <Check className="size-4" /> : <X className="size-4" />} {o.paid ? "Plătită" : "Neplătită"}
        </button>
        {next && (
          <button type="button" disabled={pending} onClick={() => run(() => updateOrderStatus(o.id, next))} className="inline-flex items-center gap-1.5 rounded-xl bg-neon-orange px-3 py-2 text-xs font-bold text-onaccent hover:brightness-110 disabled:opacity-40" data-testid="order-next">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} {STATUS_LABEL[next]}
          </button>
        )}
        {!closed && (
          <button type="button" disabled={pending} onClick={cancel} className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-white/60 hover:border-red-400/50 hover:text-red-300 disabled:opacity-40">
            <X className="size-4" /> Anulează
          </button>
        )}
        <Link href={`/dashboard/messages/${o.user_id}`} className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-white/60 hover:bg-white/5 hover:text-white">
          <MessageSquare className="size-4" /> Scrie
        </Link>
      </div>

      <div className="mt-3 flex gap-2">
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Mesaj pentru membru (opțional)" className={`${field} !py-2 text-sm`} />
        {note !== (o.admin_note ?? "") && (
          <button type="button" disabled={pending} onClick={() => run(() => setOrderNote(o.id, note))} className="shrink-0 rounded-xl border border-neon-orange/50 px-3 text-xs font-bold text-neon-orange hover:bg-neon-orange/10 disabled:opacity-40">
            Salvează
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      {dialog}
    </li>
  );
}
