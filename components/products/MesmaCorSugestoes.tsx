"use client";

import { useEffect, useState } from "react";
import { ProductCard } from "@/components/products/ProductCard";
import type { CardProduct } from "@/lib/utils";

interface Props {
  /** Cores das pecas que estao no carrinho */
  cores: (string | null | undefined)[];
  /** Produtos que ja estao no carrinho (nao sugere de novo) */
  excluirIds: string[];
}

/** "Voce tambem pode gostar!" — produtos da mesma cor das pecas do carrinho. */
export function MesmaCorSugestoes({ cores, excluirIds }: Props) {
  const [produtos, setProdutos] = useState<CardProduct[]>([]);
  const coresKey = [...new Set(cores.filter(Boolean) as string[])].sort().join("|");
  const excluirKey = [...new Set(excluirIds)].sort().join(",");

  useEffect(() => {
    if (!coresKey) {
      setProdutos([]);
      return;
    }
    let cancelado = false;
    fetch(`/api/produtos/mesma-cor?cores=${encodeURIComponent(coresKey)}&excluir=${encodeURIComponent(excluirKey)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: CardProduct[]) => {
        if (!cancelado) setProdutos(Array.isArray(data) ? data : []);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [coresKey, excluirKey]);

  if (produtos.length === 0) return null;

  return (
    <section className="mt-10">
      <h2 className="text-xl md:text-2xl font-bold text-gray-900 mb-1" style={{ fontFamily: "Playfair Display, serif" }}>
        Você também pode gostar!
      </h2>
      <p className="text-sm text-gray-500 mb-5">Peças na mesma cor das que estão no seu carrinho.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 md:gap-6">
        {produtos.map((p) => (
          <ProductCard key={p.id} product={p} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 22vw" />
        ))}
      </div>
    </section>
  );
}
