import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABELS, ORDER_STATUS_COLORS, PAYMENT_LABELS, parseProductImages, isManualSale, displayEmail } from "@/lib/utils";
import Link from "next/link";
import { ArrowLeft, Pencil, RefreshCw } from "lucide-react";
import { UpdateStatusButton } from "./UpdateStatusButton";
import { MelhorEnvioButton } from "./MelhorEnvioButton";
import { syncPendingShipments } from "@/lib/rastreio";
import { VerificarPagamentoButton } from "./VerificarPagamentoButton";
import { ConfirmarPedidoButton } from "./ConfirmarPedidoButton";
import { VendorAssignForm } from "./VendorAssignForm";
import { ZoomableImage } from "./ZoomableImage";
import { EtiquetaRetiradaButton } from "./EtiquetaRetiradaButton";
import { ROLETA_LABELS, isRoletaPremio } from "@/lib/roletaShared";

const STATUS_OPTIONS = ["PENDING", "PAID", "PREPARING", "SHIPPED", "DELIVERED", "CANCELLED"];

export default async function AdminPedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Puxa código de rastreio/status do Melhor Envio antes de mostrar o pedido
  await syncPendingShipments();
  const [order, vendors] = await Promise.all([
    prisma.order.findUnique({
      where: { id },
      include: {
        user: { include: { orders: { select: { total: true } } } },
        address: true,
        items: { include: { product: true } },
        vendor: { include: { user: { select: { name: true } } } },
      },
    }),
    prisma.vendor.findMany({
      where: { active: true },
      orderBy: { createdAt: "desc" },
      select: { id: true, user: { select: { name: true } } },
    }),
  ]);

  if (!order) notFound();

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <Link href="/admin/pedidos" className="btn-ghost text-sm py-2">
          <ArrowLeft size={18} /> Voltar
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Pedido #{order.id.slice(-8).toUpperCase()}</h1>
          <p className="text-sm text-gray-500">{formatDateTime(order.createdAt)}</p>
        </div>
        <div className="ml-auto flex items-center gap-3 flex-wrap justify-end">
          {order.status !== "CANCELLED" && (
            <Link href={`/admin/pedidos/nova?troca=${order.id}`} className="btn-outline text-sm py-2 gap-2">
              <RefreshCw size={15} /> Gerar troca
            </Link>
          )}
          {isManualSale(order.paymentMethod) && (
            <Link href={`/admin/pedidos/${order.id}/editar`} className="btn-outline text-sm py-2 gap-2">
              <Pencil size={15} /> Editar venda
            </Link>
          )}
          <span className={`badge text-sm px-4 py-1.5 ${ORDER_STATUS_COLORS[order.status]}`}>
            {ORDER_STATUS_LABELS[order.status]}
          </span>
        </div>
      </div>

      {order.roletaPremio === "BRINDE" && (
        <div className="mb-6 rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-red-800">
          <p className="font-bold">🎁 Cliente ganhou BRINDE SURPRESA na roleta</p>
          <p className="text-sm">Não esqueça de colocar o brinde exclusivo junto com o pedido.</p>
        </div>
      )}
      {order.roletaPremio && order.roletaPremio !== "BRINDE" && isRoletaPremio(order.roletaPremio) && (
        <p className="mb-4 text-sm text-gray-500">🎡 Prêmio da roleta: <strong>{ROLETA_LABELS[order.roletaPremio]}</strong></p>
      )}

      <div className="mb-6">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <h2 className="font-bold text-gray-900 mb-3">Confirmação para o cliente</h2>
          <ConfirmarPedidoButton orderId={order.id} status={order.status} confirmed={!!order.confirmedAt} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Principal */}
        <div className="lg:col-span-2 space-y-5">
          {/* Itens */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100">
              <h2 className="font-bold text-gray-900">Itens do Pedido</h2>
            </div>
            <div className="divide-y divide-gray-100">
              {order.items.map((item) => {
                const imgs = item.product ? parseProductImages(item.product.images) : [];
                // Item avulso (ex: peça do Outlet do WhatsApp) traz a própria foto em customImage.
                const img = imgs.find((i) => item.color && i.color === item.color) ?? imgs[0] ?? (item.customImage ? { url: item.customImage } : undefined);
                const name = item.product?.name ?? item.customName ?? "Item avulso";
                return (
                  <div key={item.id} className="flex items-center gap-4 p-4">
                    <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-gray-50 flex-shrink-0">
                      {img?.url && <ZoomableImage src={img.url} alt={name} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      {item.product ? (
                        <Link href={`/produtos/${item.product.slug}`} target="_blank" className="font-semibold text-gray-900 hover:text-brand-700 transition-colors text-sm truncate block">
                          {name}
                        </Link>
                      ) : (
                        <p className="font-semibold text-gray-900 text-sm truncate">{name}</p>
                      )}
                      <p className="text-xs text-gray-400 mt-0.5">
                        Qtd: {item.quantity}
                        {item.color && ` • Cor: ${item.color}`}
                        {item.size && ` • Tam: ${item.size}`}
                      </p>
                      {!item.product ? (
                        <span className="inline-block text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-2 py-0.5 mt-1">
                          {item.customName?.includes("(Outlet") ? "Outlet (WhatsApp)" : "Bolsa nova (fora do catálogo)"}
                        </span>
                      ) : item.skipStock && (
                        <span className="inline-block text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 mt-1">
                          Não descontou estoque
                        </span>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-gray-900 text-sm">{formatCurrency(item.price * item.quantity)}</p>
                      <p className="text-xs text-gray-400">{formatCurrency(item.price)} und.</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-5 bg-gray-50 space-y-2 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span><span>{formatCurrency(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Frete</span><span>{order.shipping === 0 ? "Grátis" : formatCurrency(order.shipping)}</span>
              </div>
              {order.couponCode && (
                <div className="flex justify-between text-green-700 font-medium">
                  <span>Cupom <span className="font-mono font-bold">{order.couponCode}</span></span>
                  <span>{order.couponDiscountAmount ? `-${formatCurrency(order.couponDiscountAmount)}` : "—"}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-gray-900 text-base border-t border-gray-200 pt-2">
                <span>Total</span><span>{formatCurrency(order.total)}</span>
              </div>
            </div>
          </div>

          {/* Alterar status */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-4">Alterar Status do Pedido</h2>
            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((s) => (
                <UpdateStatusButton key={s} orderId={order.id} status={s} currentStatus={order.status} label={ORDER_STATUS_LABELS[s]} />
              ))}
            </div>
          </div>
        </div>

        {/* Lateral */}
        <div className="space-y-5">
          {/* Cliente */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-4">Cliente</h2>
            <p className="font-semibold text-gray-900">{order.user.name}</p>
            {displayEmail(order.user.email) && <p className="text-sm text-gray-500 mt-0.5">{order.user.email}</p>}
            {order.user.phone && <p className="text-sm text-gray-500">{order.user.phone}</p>}
            <div className="mt-3 pt-3 border-t border-gray-100">
              <p className="text-xs text-gray-400">{order.user.orders.length} pedido{order.user.orders.length !== 1 ? "s" : ""} no total</p>
              <p className="text-xs text-gray-400">Total gasto: {formatCurrency(order.user.orders.reduce((s, o) => s + o.total, 0))}</p>
            </div>
            <Link href={`/admin/clientes/${order.user.id}`} className="text-xs text-brand-600 hover:underline mt-2 inline-block">
              Ver perfil do cliente →
            </Link>
          </div>

          {/* Endereço */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-3">
              {order.shippingCarrier === "Loja" ? "Retirada na loja" : "Endereço de entrega"}
            </h2>
            {order.shippingCarrier === "Loja" ? (
              <p className="text-sm text-gray-700">
                {order.address.street}, {order.address.number}
              </p>
            ) : (
              <>
                <p className="text-sm text-gray-700">
                  {order.address.street}, {order.address.number}
                  {order.address.complement && `, ${order.address.complement}`}
                  <br />{order.address.district}
                  <br />{order.address.city} / {order.address.state}
                  <br />CEP {order.address.zipCode}
                </p>
                {order.address.cpf && (
                  <p className="text-sm font-semibold text-gray-900 mt-2 pt-2 border-t border-gray-100">
                    CPF: <span className="font-mono">{order.address.cpf}</span>
                  </p>
                )}
              </>
            )}
          </div>

          {/* Pagamento */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-3">Pagamento</h2>
            <p className="text-sm text-gray-700">{PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod}</p>
            <VerificarPagamentoButton orderId={order.id} hasPaymentId={!!order.mpPaymentId} />
          </div>

          {/* Vendedor */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-3">Vendedor</h2>
            <VendorAssignForm
              orderId={order.id}
              vendors={vendors.map((v) => ({ id: v.id, name: v.user.name }))}
              currentVendorId={order.vendorId}
              currentVendorName={order.vendor?.user.name ?? null}
              commissionValue={order.commissionValue}
            />
          </div>

          {/* Envio */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="font-bold text-gray-900 mb-3">Envio</h2>
            {order.shippingService ? (
              <p className="text-sm text-gray-700 mb-4">
                {order.shippingCarrier} — {order.shippingService}
              </p>
            ) : (
              <p className="text-sm text-gray-400 mb-4">Serviço não informado</p>
            )}
            <div className="mb-3">
              <EtiquetaRetiradaButton
                orderCode={order.id.slice(-8).toUpperCase()}
                customerName={order.user.name ?? ""}
                customerPhone={order.user.phone ?? null}
                totalItems={order.items.reduce((s, i) => s + i.quantity, 0)}
              />
            </div>
            {(order.melhorEnvioId ||
              (order.shippingCarrier !== "Loja" && !["SHIPPED", "DELIVERED", "CANCELLED"].includes(order.status))) && (
              <MelhorEnvioButton
                orderId={order.id}
                melhorEnvioId={order.melhorEnvioId ?? null}
                trackingCode={order.trackingCode ?? null}
                zipCode={order.address.zipCode}
                totalItems={order.items.reduce((s, i) => s + i.quantity, 0)}
                orderTotal={order.total}
                shippingServiceId={order.shippingServiceId ?? null}
                shippingLabel={order.shippingService ? `${order.shippingCarrier} — ${order.shippingService}` : null}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
