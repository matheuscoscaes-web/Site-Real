import { NextRequest, NextResponse } from "next/server";
import { MercadoPagoConfig, Payment } from "mercadopago";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ownsOrder } from "@/lib/guestOrder";
import { ensureStockForPayment } from "@/lib/orders";
import { InsufficientStockError } from "@/lib/stock";
import { isValidCpf } from "@/lib/utils";
import { roletaPixPercent, valoresPorPagamento } from "@/lib/roleta";

const client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN! });

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const { orderId, cpf: rawCpf, orderToken } = await request.json();
  const cpf = typeof rawCpf === "string" ? rawCpf.replace(/\D/g, "") : "";
  if (cpf && !isValidCpf(cpf)) {
    return NextResponse.json({ error: "Esse CPF não existe — confira se não trocou algum número." }, { status: 400 });
  }

  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true } } } });
  if (!order) return NextResponse.json({ error: "Pedido não encontrado" }, { status: 404 });
  if (!ownsOrder(order, session?.user.id, orderToken)) return NextResponse.json({ error: "Não autorizado" }, { status: 403 });
  if (order.status !== "PENDING" && order.status !== "CANCELLED") {
    return NextResponse.json({ error: "Pedido não está mais pendente de pagamento" }, { status: 409 });
  }

  try {
    await ensureStockForPayment(order);
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      return NextResponse.json({ error: `${err.message}. Volte ao carrinho e ajuste o pedido antes de tentar pagar de novo.` }, { status: 409 });
    }
    throw err;
  }

  // Premio da roleta de desconto no PIX: desconto sobre os produtos, so quando paga no PIX
  const pixValores = roletaPixPercent(order.roletaPremio) > 0 ? valoresPorPagamento(order, "pix") : null;
  const pixAmount = pixValores ? pixValores.total : order.total;

  const payment = new Payment(client);

  let result;
  try {
    result = await payment.create({
      body: {
        payment_method_id: "pix",
        transaction_amount: pixAmount,
        description: "Hearts Couro",
        external_reference: orderId,
        notification_url: `${process.env.NEXT_PUBLIC_URL}/api/mercadopago/webhook`,
        payer: {
          email: order.user.email,
          ...(cpf ? { identification: { type: "CPF", number: cpf } } : {}),
        },
      },
      // O CPF entra na chave: se a primeira tentativa foi com CPF errado, o Mercado
      // Pago devolvia o mesmo erro guardado pra chave e a pessoa nunca conseguia
      // gerar o PIX, mesmo depois de corrigir o número.
      requestOptions: { idempotencyKey: `pix-${orderId}-${cpf || "semcpf"}-${pixAmount}` },
    });
  } catch (err) {
    console.error("Erro ao criar pagamento PIX no Mercado Pago:", err);
    const message = err instanceof Error ? err.message : JSON.stringify(err);
    if (/identification|cpf|document/i.test(message)) {
      return NextResponse.json({ error: "O Mercado Pago não aceitou esse CPF. Confira os números ou use o CPF de quem vai pagar." }, { status: 400 });
    }
    return NextResponse.json({ error: "Não conseguimos gerar o PIX agora. Tente de novo em instantes ou chame a gente no WhatsApp." }, { status: 500 });
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      status: "PENDING",
      mpPaymentId: result.id ? String(result.id) : null,
      ...(pixValores ? { total: pixValores.total, commissionValue: pixValores.commissionValue } : {}),
    },
  });

  const qrCode = result.point_of_interaction?.transaction_data?.qr_code ?? null;
  const qrBase64 = result.point_of_interaction?.transaction_data?.qr_code_base64 ?? null;

  if (!qrCode) {
    console.error("Mercado Pago não retornou QR Code para o pagamento PIX:", JSON.stringify(result));
    return NextResponse.json({ error: "Erro ao gerar PIX" }, { status: 500 });
  }

  return NextResponse.json({ qrCode, qrBase64, amount: pixAmount });
}
