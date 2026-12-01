/**
 * Roleta de premios: na primeira visita o cliente gira e ganha UM destes premios.
 * O sorteio e feito no servidor e o premio fica num cookie assinado (HMAC), entao
 * o navegador nao consegue inventar ou trocar o premio.
 *
 * Preso ao cliente: assim que a pessoa e identificada (login, ou o e-mail da
 * compra sem login, que vira conta), o premio vai pra tabela roleta_premios.
 * Dali pra frente vale o premio da CONTA, em qualquer aparelho: girar de novo em
 * outro navegador nao troca nem soma premio enquanto o da conta estiver valendo.
 *
 * Os premios valem junto com a oferta de 50% e com cupom.
 */
import crypto from "crypto";
import { prisma } from "./prisma";

import { ROLETA_PREMIOS_SORTEIO, isRoletaPremio, roletaPixPercent, type RoletaPremio } from "./roletaShared";

export * from "./roletaShared";

function sign(payload: string): string {
  return crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET!).update(`roleta:${payload}`).digest("hex");
}

/** Valor do cookie: "PREMIO.expiraEmMs.assinatura" */
export function encodeRoletaCookie(premio: RoletaPremio, expiresAt: number): string {
  const payload = `${premio}.${expiresAt}`;
  return `${payload}.${sign(payload)}`;
}

export function decodeRoletaCookie(value: string | undefined | null): { premio: RoletaPremio; expiresAt: number } | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [premio, exp, sig] = parts;
  if (!isRoletaPremio(premio)) return null;
  const expected = sign(`${premio}.${exp}`);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  return { premio, expiresAt };
}

export function sortearPremio(): RoletaPremio {
  return ROLETA_PREMIOS_SORTEIO[crypto.randomInt(ROLETA_PREMIOS_SORTEIO.length)];
}

/** Desconto do PIX (5% ou 10%, conforme o premio) sobre os produtos ja com cupom, sem o frete. */
export function roletaPixDiscount(subtotal: number, couponDiscountAmount: number | null | undefined, percent: number): number {
  const base = Math.max(0, subtotal - (couponDiscountAmount ?? 0));
  return Math.round(base * percent) / 100;
}

export interface RoletaAtiva {
  premio: RoletaPremio;
  expiresAt: number;
}

/**
 * Premio que vale pra esta pessoa agora.
 * - Sem conta identificada: o do cookie do navegador.
 * - Com conta: se a conta ja tem premio valendo, e ele (o cookie e ignorado);
 *   senao, um premio valido do cookie passa a ser da conta.
 */
export async function resolveRoletaPremio(userId: string | null | undefined, cookieValue: string | undefined | null): Promise<RoletaAtiva | null> {
  const cookie = decodeRoletaCookie(cookieValue);
  if (!userId) return cookie;

  const row = await prisma.roletaPremio.findUnique({ where: { userId } });
  if (row && row.expiresAt.getTime() > Date.now() && isRoletaPremio(row.premio)) {
    return { premio: row.premio, expiresAt: row.expiresAt.getTime() };
  }
  if (!cookie) return null;

  await prisma.roletaPremio.upsert({
    where: { userId },
    create: { userId, premio: cookie.premio, expiresAt: new Date(cookie.expiresAt) },
    update: { premio: cookie.premio, expiresAt: new Date(cookie.expiresAt) },
  });
  return cookie;
}

/** Grava um premio recem-sorteado na conta (quando a pessoa ja esta logada). */
export async function salvarRoletaNaConta(userId: string, premio: RoletaPremio, expiresAt: number): Promise<void> {
  await prisma.roletaPremio.upsert({
    where: { userId },
    create: { userId, premio, expiresAt: new Date(expiresAt) },
    update: { premio, expiresAt: new Date(expiresAt) },
  });
}

type PedidoValores = {
  subtotal: number;
  shipping: number;
  couponDiscountAmount: number | null;
  roletaPremio: string | null;
  vendorId: string | null;
  resellerId: string | null;
  commissionValue: number | null;
};

/**
 * Total e comissao do pedido conforme a forma de pagamento. So muda algo quando o
 * premio e de desconto no PIX (5% ou 10%): no PIX sai com desconto, no cartao/boleto volta pro cheio.
 * Comissao segue a regra da criacao do pedido (2,5% revendedora, 5% vendedora)
 * sobre o que o cliente pagou pelos produtos, sem frete.
 */
export function valoresPorPagamento(order: PedidoValores, metodo: "pix" | "outro"): { total: number; commissionValue: number | null } {
  const produtos = order.subtotal - (order.couponDiscountAmount ?? 0);
  const pct = roletaPixPercent(order.roletaPremio);
  const desconto = pct > 0 && metodo === "pix" ? roletaPixDiscount(order.subtotal, order.couponDiscountAmount, pct) : 0;
  const pagoProdutos = produtos - desconto;
  const total = Math.round((pagoProdutos + order.shipping) * 100) / 100;
  let commissionValue = order.commissionValue;
  if (order.resellerId) commissionValue = pagoProdutos * 0.025;
  else if (order.vendorId) commissionValue = pagoProdutos * 0.05;
  return { total, commissionValue };
}

/**
 * Pagamento aprovado (webhook/verificacao): acerta total e comissao de pedido com
 * desconto no PIX da roleta pela forma como foi pago de verdade (ex: gerou PIX, tentou cartao,
 * e no fim pagou o PIX antigo).
 */
export async function acertarTotalPago(orderId: string, payment: { status?: string | null; payment_method_id?: string | null }): Promise<void> {
  if (payment.status !== "approved") return;
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || roletaPixPercent(order.roletaPremio) === 0) return;
  const v = valoresPorPagamento(order, payment.payment_method_id === "pix" ? "pix" : "outro");
  if (v.total !== order.total || v.commissionValue !== order.commissionValue) {
    await prisma.order.update({ where: { id: orderId }, data: { total: v.total, commissionValue: v.commissionValue } });
  }
}
