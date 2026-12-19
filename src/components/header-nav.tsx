"use client";

import { CalendarDays, House, Info, LayoutDashboard, LogOut, MessageSquare, Rss, ShoppingBag, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Avatar } from "./avatar";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/(auth)/actions";
import { Logo } from "@/components/logo";
import { RoleBadge } from "@/components/role-badge";
import { ThemeToggle } from "@/components/theme-toggle";
import type { AppRole } from "@/lib/supabase/database.types";

type Item = { href: string; label: string; icon: LucideIcon; badge?: number };

function Badge({ n }: { n: number }) {
  return (
    <span data-testid="unread-badge" className="grid min-w-5 place-items-center rounded-full bg-neon-green px-1 text-[10px] font-black leading-5 text-onaccent">
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function HeaderNav({
  name,
  avatarUrl,
  role,
  dashboard,
  messagesHref,
  unread,
}: {
  name: string;
  avatarUrl: string | null;
  role: AppRole;
  dashboard: { href: string; label: string } | null;
  messagesHref: string;
  unread: number;
}) {
  const pathname = usePathname();
  const items: Item[] = [
    { href: "/", label: "Acasă", icon: House },
    { href: "/feed", label: "AcroMib", icon: Rss },
    { href: "/schedule", label: "Program", icon: CalendarDays },
    ...(dashboard ? [{ ...dashboard, icon: LayoutDashboard }] : []),
    { href: messagesHref, label: "Mesaje", icon: MessageSquare, badge: unread },
    { href: "/magazin", label: "Magazin", icon: ShoppingBag },
    { href: "/despre", label: "Despre Noi", icon: Info },
  ];
  const tabs: Item[] = [
    ...items.slice(0, 3),
    { href: "/magazin", label: "Magazin", icon: ShoppingBag },
    { href: messagesHref, label: "Mesaje", icon: MessageSquare, badge: unread },
    dashboard ? { ...dashboard, icon: LayoutDashboard } : { href: "/profil", label: "Profil", icon: UserRound },
  ];
  const active = (href: string) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

  return (
    <>
      <div className="h-[env(safe-area-inset-top)] md:hidden" />
      <header className="sticky top-0 z-30 hidden border-b border-white/10 bg-ink/70 backdrop-blur-md backdrop-saturate-150 md:block">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-neon-orange/50 to-transparent" />
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Logo href="/" />

          <nav className="ml-2 flex items-center gap-0.5" aria-label="Navigare principală">
            {items.map(({ href, label, icon: Icon, badge }) => (
              <Link
                key={href}
                href={href}
                aria-current={active(href) ? "page" : undefined}
                aria-label={label}
                className={`relative inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold transition active:scale-95 ${
                  active(href) ? "bg-neon-orange/15 text-neon-orange shadow-neon-sm ring-1 ring-neon-orange/60" : "text-white/70 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon className="size-4" />
                <span className="hidden lg:inline">{label}</span>
                {!!badge && <Badge n={badge} />}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle compact />
            <Link
              href="/profil"
              aria-label="Profilul meu"
              aria-current={active("/profil") ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-2xl border py-1 pl-1 pr-3 transition hover:border-neon-orange/70 ${active("/profil") ? "border-neon-orange bg-neon-orange/15" : "border-white/10 bg-white/[0.03]"}`}
              data-testid="header-user"
            >
              <Avatar name={name} url={avatarUrl} className="size-8" textClassName="text-xs" />
              <span className="hidden min-w-0 flex-col leading-tight lg:flex">
                <span className="max-w-36 truncate text-sm font-semibold">{name}</span>
                <RoleBadge role={role} className="mt-0.5 w-fit !px-1.5 !py-0 !text-[9px]" />
              </span>
            </Link>
            <form action={signOut}>
              <button type="submit" className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white/70 transition hover:bg-red-500/10 hover:text-red-300">
                <LogOut className="size-4" />
                <span className="hidden lg:inline">Deconectare</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-ink/70 pb-[env(safe-area-inset-bottom)] backdrop-blur-md backdrop-saturate-150 md:hidden" aria-label="Navigare mobilă" data-testid="bottom-nav">
        <ul className="mx-auto flex max-w-md">
          {tabs.map(({ href, label, icon: Icon, badge }) => (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active(href) ? "page" : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-[10px] min-[380px]:text-[11px] font-semibold transition-transform active:scale-95 ${active(href) ? "text-neon-orange" : "text-white/60"}`}
              >
                {active(href) && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-neon-orange shadow-[0_0_10px_rgb(255_106_0)]" />}
                <span className="relative">
                  <Icon className="size-5" />
                  {!!badge && (
                    <span className="absolute -right-3 -top-2">
                      <Badge n={badge} />
                    </span>
                  )}
                </span>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
