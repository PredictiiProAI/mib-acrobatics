import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/lib/auth";
import { enforceRequestedDocuments } from "@/lib/documents-gate";

export default async function ShopLayout({ children }: LayoutProps<"/magazin">) {
  const user = await requireUser("/magazin");
  await enforceRequestedDocuments(user, "/magazin");
  return (
    <>
      <AppHeader user={user} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 md:pb-10">{children}</main>
    </>
  );
}
