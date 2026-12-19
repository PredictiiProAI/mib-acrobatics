import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { ButtonLink } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { STAFF_ROLES } from "@/lib/roles";
import { getAllOrders, getProducts } from "@/lib/shop.server";
import { stripeEnabled } from "@/lib/stripe.server";
import { ShopAdmin } from "./shop-admin";

export const metadata: Metadata = { title: "Magazin" };

export default async function DashboardShopPage({ searchParams }: PageProps<"/dashboard/shop">) {
  const me = await requireRole(STAFF_ROLES, "/dashboard/shop");
  const { tab } = await searchParams;
  const [products, orders] = await Promise.all([getProducts(), getAllOrders()]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-neon-orange">E-commerce</p>
          <h1 className="mt-2 font-display text-3xl font-black sm:text-4xl">Magazin</h1>
          <p className="mt-2 max-w-2xl text-white/60">Adaugă produse cu poze, prețuri, mărimi și stoc, și gestionează comenzile membrilor.</p>
        </div>
        <ButtonLink href="/magazin" variant="ghost">
          <ExternalLink className="size-4" /> Vezi ca membru
        </ButtonLink>
      </div>
      {!stripeEnabled() && (
        <p className="rounded-2xl border border-neon-orange/40 bg-neon-orange/10 px-4 py-3 text-sm text-neon-orange">
          Plata cu cardul este oprită până adaugi cheile Stripe în Vercel. Membrii pot comanda acum cu plata la club.
        </p>
      )}
      <ShopAdmin userId={me.id} products={products} orders={orders} initialTab={tab === "comenzi" ? "orders" : "products"} />
    </div>
  );
}
