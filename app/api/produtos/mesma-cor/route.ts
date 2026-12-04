import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { toCardProduct } from "@/lib/utils";
import { colorFamiliesOf } from "@/lib/colorFamilies";
import type { Product } from "@/types";

export const dynamic = "force-dynamic";

/**
 * "Voce tambem pode gostar!" do carrinho: produtos com estoque na mesma familia de
 * cor das pecas do carrinho (Caramelo puxa Whiskey, Conhaque...).
 * GET /api/produtos/mesma-cor?cores=Caramelo|Preto&excluir=id1,id2
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const cores = (searchParams.get("cores") ?? "").split("|").map((c) => c.trim()).filter(Boolean).slice(0, 10);
  const excluir = new Set((searchParams.get("excluir") ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const limite = Math.min(Number(searchParams.get("limite")) || 6, 12);

  const familias = new Set(cores.flatMap((c) => colorFamiliesOf(c)));
  if (familias.size === 0) return NextResponse.json([]);
  const mesmaCor = (color: string) => colorFamiliesOf(color).some((f) => familias.has(f));

  const produtos = await prisma.product.findMany({
    where: { active: true, id: { notIn: [...excluir] } },
    include: { variants: true },
    orderBy: { createdAt: "desc" },
  });

  const candidatos = (produtos as unknown as Product[])
    .map((p) => ({
      p,
      estoque: (p.variants ?? []).filter((v) => v.color && v.stock > 0 && mesmaCor(v.color)).reduce((s, v) => s + v.stock, 0),
    }))
    .filter((c) => c.estoque > 0);

  // Destaques primeiro; o resto embaralhado pra nao mostrar sempre as mesmas
  const embaralhados = candidatos
    .map((c) => ({ ...c, sorte: Math.random() + (c.p.featured ? 1 : 0) }))
    .sort((a, b) => b.sorte - a.sorte)
    .slice(0, limite)
    .map((c) => toCardProduct(c.p, mesmaCor));

  return NextResponse.json(embaralhados, { headers: { "Cache-Control": "no-store" } });
}
