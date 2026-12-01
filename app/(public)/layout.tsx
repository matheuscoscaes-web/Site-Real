import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { WhatsappFloatButton } from "@/components/layout/WhatsappFloatButton";
import { RoletaPopup } from "@/components/layout/RoletaPopup";
import { ActiveCouponBar } from "@/components/layout/ActiveCoupon";
import { BlackBar, BlackModeProvider } from "@/components/layout/BlackMode";
import { getPublicCategoryTree } from "@/lib/product-categories";
import { isBlackModeActive, isFlashSaleActive, isNatalModeActive } from "@/lib/black";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const categories = await getPublicCategoryTree();

  return (
    <BlackModeProvider active={isBlackModeActive()} flashSale={isFlashSaleActive()} natal={isNatalModeActive()}>
      <Header categories={categories} />
      <main className="min-h-screen pt-16 md:pt-20">
        <BlackBar />
        <ActiveCouponBar />
        {children}
      </main>
      <Footer categories={categories} />
      <WhatsappFloatButton />
      <RoletaPopup />
    </BlackModeProvider>
  );
}
