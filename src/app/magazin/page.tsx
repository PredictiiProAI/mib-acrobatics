import type { Metadata } from "next";
import { Package, Settings2 } from "lucide-react";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { getProducts } from "@/lib/shop.server";
import { stripeEnabled } from "@/lib/stripe.server";
import { ShopView } from "./shop-view";

export const metadata: Metadata = { title: "Magazin" };

export default async function ShopPage() {
  const user = await requireUser("/magazin");
  const products = (await getProducts()).filter((p) => p.active);
  const staff = isStaff(user.role);

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-neon-orange/20 via-carbon to-neon-green/10 p-5 sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full bg-neon-orange/25 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-neon-orange">MIB Store</p>
            <h1 className="mt-2 font-display text-2xl font-black sm:text-3xl md:text-4xl">
              Magazin <span className="text-gradient">MIB Acrobatics</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm text-white/60">Echipament și produse oficiale ale clubului. Comanzi aici și ridici de la club.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/magazin/comenzi" variant="ghost">
              <Package className="size-4" /> Comenzile mele
            </ButtonLink>
            {staff && (
              <ButtonLink href="/dashboard/shop">
                <Settings2 className="size-4" /> Administrează
              </ButtonLink>
            )}
          </div>
        </div>
      </section>

      <ShopView products={products} cardEnabled={stripeEnabled()} />
    </div>
  );
}
