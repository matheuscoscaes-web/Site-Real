"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Loader2, ShoppingBag } from "lucide-react";
import { useCartStore } from "@/store/cartStore";
import { useCouponStore, couponUnitPrice } from "@/store/couponStore";
import { useMounted } from "@/lib/useMounted";
import { formatCurrency, parseProductImages, isCupomElegivel, isFreteGratisElegivel, type CardProduct } from "@/lib/utils";

/**
 * Passo entre o carrinho e o checkout: "Voce tambem pode gostar!" com pecas da
 * mesma cor das que estao no carrinho, cada uma com botao de adicionar direto.
 * Sem sugestao, segue direto pro checkout.
 */
export default function SugestoesPage() {
  const router = useRouter();
  const mounted = useMounted();
  const items = useCartStore((s) => s.items);
  const [produtos, setProdutos] = useState<CardProduct[] | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState("/checkout");

  useEffect(() => {
    const cupom = new URLSearchParams(window.location.search).get("cupom");
    if (cupom) setCheckoutUrl(`/checkout?cupom=${encodeURIComponent(cupom)}`);
  }, []);

  // Busca uma vez so, com o carrinho como estava ao chegar (adicionar aqui nao recarrega a lista)
  useEffect(() => {
    if (!mounted || produtos !== null) return;
    if (items.length === 0) {
      router.replace("/carrinho");
      return;
    }
    const cores = [...new Set(items.map((i) => i.color).filter(Boolean) as string[])].sort().join("|");
    const excluir = [...new Set(items.map((i) => i.productId))].join(",");
    if (!cores) {
      setProdutos([]);
      return;
    }
    fetch(`/api/produtos/mesma-cor?cores=${encodeURIComponent(cores)}&excluir=${encodeURIComponent(excluir)}&limite=8`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: CardProduct[]) => setProdutos(Array.isArray(data) ? data : []))
      .catch(() => setProdutos([]));
  }, [mounted, items, produtos, router]);

  // Nada pra sugerir: nao mostra pagina vazia, vai direto pro pagamento.
  // Com sugestao: abre no topo (vinha rolada da posicao do botao no carrinho).
  useEffect(() => {
    if (produtos === null) return;
    if (produtos.length === 0) router.replace(checkoutUrl);
    else window.scrollTo(0, 0);
  }, [produtos, checkoutUrl, router]);

  if (!mounted || produtos === null || produtos.length === 0) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-brand-700" size={36} />
      </div>
    );
  }

  const totalItens = items.reduce((s, i) => s + i.quantity, 0);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);

  return (
    <div className="container-main py-8 md:py-12 pb-36">
      <div className="text-center max-w-xl mx-auto mb-8">
        <p className="text-xs uppercase tracking-[0.25em] text-brand-700 font-semibold mb-2">Antes de finalizar</p>
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mb-2" style={{ fontFamily: "Playfair Display, serif" }}>
          Você também pode gostar!
        </h1>
        <p className="text-sm text-gray-500">Peças na mesma cor das que estão no seu carrinho. Toque em adicionar e ela vai junto no pedido.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
        {produtos.map((p) => (
          <SugestaoCard key={p.id} product={p} />
        ))}
      </div>

      {/* Barra fixa: resumo + seguir pro pagamento */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-gray-100 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
        <div className="container-main py-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-gray-500 flex items-center gap-1">
              <ShoppingBag size={13} /> {totalItens} {totalItens === 1 ? "item" : "itens"} no carrinho
            </p>
            <p className="font-bold text-gray-900">{formatCurrency(subtotal)}</p>
          </div>
          <Link href={checkoutUrl} className="hidden sm:inline text-sm text-gray-500 hover:text-gray-800 underline underline-offset-2">
            Não, obrigado
          </Link>
          <Link href={checkoutUrl} className="btn-primary py-3.5 px-5 md:px-8 text-sm md:text-base whitespace-nowrap">
            Continuar para o pagamento <ArrowRight size={18} />
          </Link>
        </div>
      </div>
    </div>
  );
}

function SugestaoCard({ product }: { product: CardProduct }) {
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);
  const items = useCartStore((s) => s.items);
  const coupon = useCouponStore((s) => s.coupon);

  // A cor sugerida e a que combina com o carrinho (a API ja manda a foto dela primeiro)
  const cor = product.preferredColor ?? null;
  const variantes = (product.variants ?? []).filter((v) => v.color === cor && v.stock > 0);
  const tamanhos = [...new Set(variantes.map((v) => v.size).filter(Boolean) as string[])];
  const [tamanho, setTamanho] = useState<string | null>(null);
  const [erro, setErro] = useState(false);

  const image = parseProductImages(product.images)[0]?.url ?? "";
  const precoCupom = couponUnitPrice(coupon, product.price, isCupomElegivel(product.permiteCupom));

  const tamanhoEscolhido = tamanhos.length > 0 ? tamanho : null;
  const itemId = `${product.id}-${cor || ""}-${tamanhoEscolhido || ""}`;
  const noCarrinho = items.some((i) => i.id === itemId);

  function adicionar() {
    if (tamanhos.length > 0 && !tamanho) {
      setErro(true);
      return;
    }
    addItem({
      productId: product.id,
      name: product.name,
      price: product.price,
      image,
      quantity: 1,
      color: cor ?? undefined,
      size: tamanhoEscolhido ?? undefined,
      slug: product.slug,
      cupomElegivel: isCupomElegivel(product.permiteCupom),
      freteGratisElegivel: isFreteGratisElegivel(product.categories),
      freteGratis: !!product.freteGratis,
    });
  }

  return (
    <div className={`rounded-2xl border p-2.5 md:p-3 flex flex-col transition-colors ${noCarrinho ? "border-green-500 bg-green-50/40" : "border-gray-100 bg-white"}`}>
      <Link
        href={`/produtos/${product.slug}${cor ? `?cor=${encodeURIComponent(cor)}` : ""}`}
        className="relative block overflow-hidden rounded-xl bg-cream-50 aspect-[3/4]"
      >
        <Image src={image} alt={product.name} fill className="object-cover" sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 22vw" />
        {noCarrinho && (
          <span className="absolute top-2 left-2 bg-green-600 text-white text-[10px] font-semibold px-2 py-1 rounded-full flex items-center gap-1">
            <Check size={12} /> No carrinho
          </span>
        )}
      </Link>

      <div className="mt-2.5 flex-1 flex flex-col">
        <h3 className="text-sm font-medium text-gray-900 line-clamp-2 leading-snug">{product.name}</h3>
        {cor && <p className="text-[11px] text-gray-400 mt-0.5">Cor: {cor}</p>}
        {precoCupom !== null ? (
          <div className="flex flex-wrap items-baseline gap-x-1.5 mt-1">
            <p className="text-[15px] font-bold text-brand-700">{formatCurrency(precoCupom)}</p>
            <p className="text-[11px] text-gray-400 line-through">{formatCurrency(product.price)}</p>
          </div>
        ) : (
          <p className="text-[15px] font-bold text-gray-900 mt-1">{formatCurrency(product.price)}</p>
        )}

        {tamanhos.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {tamanhos.map((t) => (
              <button
                key={t}
                onClick={() => { setTamanho(t); setErro(false); }}
                className={`min-w-[2.25rem] px-2 py-1 text-xs rounded-lg border transition-colors ${tamanho === t ? "border-brand-700 bg-brand-700 text-white" : "border-gray-200 text-gray-700 hover:border-brand-700"}`}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {erro && <p className="text-[11px] text-red-600 mt-1">Escolha o tamanho</p>}

        <div className="mt-auto pt-3">
          {noCarrinho ? (
            <button
              onClick={() => removeItem(itemId)}
              className="w-full py-2.5 rounded-full text-[13px] font-semibold border border-gray-200 text-gray-600 hover:border-red-300 hover:text-red-600 transition-colors"
            >
              Remover
            </button>
          ) : (
            <button
              onClick={adicionar}
              className="w-full py-2.5 rounded-full text-[13px] font-semibold bg-brand-700 text-white hover:bg-brand-800 active:scale-95 transition-all flex items-center justify-center gap-1.5"
            >
              <ShoppingBag size={15} /> Adicionar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
