import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./prisma";

export class InsufficientStockError extends Error {
  constructor(public productName: string) {
    super(`Estoque insuficiente para "${productName}"`);
  }
}

export interface StockItem {
  productId: string;
  quantity: number;
  color?: string | null;
  size?: string | null;
  skipStock?: boolean;
}

/**
 * Desconta estoque de forma atomica (UPDATE ... WHERE stock >= quantity), pra
 * duas compras simultaneas da ultima unidade nao passarem as duas. Lanca
 * InsufficientStockError e reverte a transacao se nao tiver estoque suficiente.
 *
 * O estoque vive só em ProductVariant (não existe mais estoque geral no Product) —
 * todo produto tem ao menos uma variante, mesmo sem cor/tamanho (color/size null).
 */
export async function decrementStockForItems(tx: Prisma.TransactionClient, items: StockItem[]) {
  for (const item of items) {
    if (item.skipStock) continue;

    const variant = await tx.productVariant.findFirst({
      where: { productId: item.productId, color: item.color || null, size: item.size || null },
    });
    if (!variant) {
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      throw new InsufficientStockError(product?.name ?? "produto");
    }
    const res = await tx.productVariant.updateMany({
      where: { id: variant.id, stock: { gte: item.quantity } },
      data: { stock: { decrement: item.quantity } },
    });
    if (res.count === 0) {
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      throw new InsufficientStockError(product?.name ?? "produto");
    }
  }
}

/**
 * So confere se tem estoque, sem descontar nada. Pedido do site so tira do
 * estoque quando e pago, entao na criacao e antes de pagar a gente so confere.
 */
export async function assertStockAvailable(items: StockItem[], client: PrismaClient | Prisma.TransactionClient = prisma) {
  for (const item of items) {
    if (item.skipStock) continue;
    const variant = await client.productVariant.findFirst({
      where: { productId: item.productId, color: item.color || null, size: item.size || null },
    });
    if (!variant || variant.stock < item.quantity) {
      const product = await client.product.findUnique({ where: { id: item.productId } });
      throw new InsufficientStockError(product?.name ?? "produto");
    }
  }
}

/**
 * Tira do estoque os itens de um pedido que acabou de ser pago (ou voltou a
 * valer). O pagamento ja aconteceu, entao nunca falha: desconta o que tiver,
 * sem deixar o estoque negativo, e avisa no log se faltou peca.
 */
export async function reclaimStockForItems(items: StockItem[], client: PrismaClient | Prisma.TransactionClient = prisma) {
  for (const item of items) {
    if (item.skipStock) continue;

    const variant = await client.productVariant.findFirst({
      where: { productId: item.productId, color: item.color || null, size: item.size || null },
    });
    if (!variant) continue;
    const res = await client.productVariant.updateMany({
      where: { id: variant.id, stock: { gte: item.quantity } },
      data: { stock: { decrement: item.quantity } },
    });
    if (res.count === 0) {
      await client.productVariant.update({ where: { id: variant.id }, data: { stock: 0 } });
      console.warn(`Pedido pago sem estoque reservado: variante ${variant.id} zerada (faltou ${item.quantity - variant.stock} un.)`);
    }
  }
}

/** Devolve ao estoque os itens de um pedido cancelado. */
export async function restoreStockForItems(items: StockItem[], client: PrismaClient | Prisma.TransactionClient = prisma) {
  for (const item of items) {
    if (item.skipStock) continue;

    const variant = await client.productVariant.findFirst({
      where: { productId: item.productId, color: item.color || null, size: item.size || null },
    });
    if (variant) {
      await client.productVariant.update({ where: { id: variant.id }, data: { stock: { increment: item.quantity } } });
    }
  }
}
