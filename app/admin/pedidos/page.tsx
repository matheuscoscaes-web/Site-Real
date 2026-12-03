import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABELS, ORDER_STATUS_COLORS, isManualSale, displayEmail } from "@/lib/utils";
import { ChevronRight, ChevronLeft, Search, Plus } from "lucide-react";
import { MarcarEnviadoButton } from "./MarcarEnviadoButton";
import { VerificarPagamentosButton } from "./VerificarPagamentosButton";
import { syncPendingShipments } from "@/lib/rastreio";

const PAGE_SIZE = 50;

const STATUS_LIST = ["", "PENDING", "PAID", "PREPARING", "SHIPPED", "DELIVERED", "CANCELLED"];
const ORIGEM_LIST = [
  { value: "", label: "Todas as origens" },
  { value: "site", label: "Venda direta (site)" },
  { value: "vendedor", label: "Vendedores" },
  { value: "revendedor", label: "Revendedores" },
];

export default async function AdminPedidosPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; origem?: string; vendorId?: string; busca?: string; pagina?: string; cupom?: string }>;
}) {
  const { status, origem, vendorId, busca, pagina, cupom } = await searchParams;
  const page = Math.max(1, Number(pagina) || 1);

  // Atualiza rastreio/status com o Melhor Envio antes de listar (reserva do webhook)
  await syncPendingShipments();

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (cupom) where.couponCode = cupom;
  if (vendorId) where.vendorId = vendorId;
  else if (origem === "site") where.vendorId = null;
  else if (origem === "vendedor") { where.vendorId = { not: null }; where.resellerId = null; }
  else if (origem === "revendedor") where.resellerId = { not: null };
  if (busca?.trim()) {
    const termo = busca.trim();
    where.OR = [
      { user: { name: { contains: termo, mode: "insensitive" } } },
      { user: { phone: { contains: termo } } },
      { couponCode: { contains: termo, mode: "insensitive" } },
      { items: { some: { product: { name: { contains: termo, mode: "insensitive" } } } } },
    ];
  }

  // 50 por página: antes a lista desenhava todos os pedidos de uma vez
  const desde30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [total, orders, vendors, cuponsUsados] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        status: true,
        total: true,
        createdAt: true,
        confirmedAt: true,
        paymentMethod: true,
        trackingCode: true,
        couponCode: true,
        user: { select: { name: true, email: true } },
        _count: { select: { items: true } },
        vendor: { select: { user: { select: { name: true } } } },
        reseller: { select: { user: { select: { name: true } } } },
      },
    }),
    prisma.vendor.findMany({ select: { id: true, user: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
    // Quais cupons a clientela está usando (só pedidos pagos dos últimos 30 dias)
    prisma.order.groupBy({
      by: ["couponCode"],
      where: { couponCode: { not: null }, createdAt: { gte: desde30d }, status: { in: ["PAID", "PREPARING", "SHIPPED", "DELIVERED"] } },
      _count: { _all: true },
      _sum: { couponDiscountAmount: true, total: true },
    }),
  ]);
  const rankingCupons = [...cuponsUsados].sort((a, b) => b._count._all - a._count._all);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number) => ({
    pathname: "/admin/pedidos",
    query: {
      ...(status ? { status } : {}),
      ...(origem ? { origem } : {}),
      ...(vendorId ? { vendorId } : {}),
      ...(busca ? { busca } : {}),
      ...(cupom ? { cupom } : {}),
      ...(p > 1 ? { pagina: String(p) } : {}),
    },
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Pedidos</h1>
          <p className="text-sm text-gray-500 mt-1">{total} pedido{total !== 1 ? "s" : ""}{status ? ` com status "${ORDER_STATUS_LABELS[status]}"` : ""}{cupom ? ` com o cupom ${cupom}` : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          <VerificarPagamentosButton />
          <Link href="/admin/pedidos/nova" className="btn-primary gap-2 text-sm py-2.5">
            <Plus size={16} /> Nova venda
          </Link>
        </div>
      </div>

      {/* Cupons usados nos últimos 30 dias */}
      {rankingCupons.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-5">
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <p className="text-sm font-bold text-gray-900">Cupons usados nos últimos 30 dias <span className="font-normal text-gray-400">(pedidos pagos)</span></p>
            {cupom && (
              <Link href={{ pathname: "/admin/pedidos", query: { ...(status ? { status } : {}), ...(origem ? { origem } : {}), ...(vendorId ? { vendorId } : {}) } }} className="text-xs text-brand-600 font-semibold hover:underline whitespace-nowrap">
                Ver todos os pedidos
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {rankingCupons.map((c) => (
              <Link
                key={c.couponCode}
                href={{ pathname: "/admin/pedidos", query: { cupom: c.couponCode! } }}
                className={`border rounded-xl px-3 py-2 text-xs transition-all ${cupom === c.couponCode ? "border-green-600 bg-green-50" : "border-gray-200 hover:border-gray-400"}`}
              >
                <span className="font-mono font-bold text-green-700">{c.couponCode}</span>
                <span className="text-gray-700 font-semibold"> · {c._count._all} pedido{c._count._all !== 1 ? "s" : ""}</span>
                <span className="block text-gray-400 mt-0.5">
                  vendeu {formatCurrency(c._sum.total ?? 0)} · desconto {formatCurrency(c._sum.couponDiscountAmount ?? 0)}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Busca por produto, cliente, telefone ou cupom */}
      <form method="GET" className="flex gap-2 mb-4">
        {status && <input type="hidden" name="status" value={status} />}
        {origem && <input type="hidden" name="origem" value={origem} />}
        {vendorId && <input type="hidden" name="vendorId" value={vendorId} />}
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            name="busca"
            defaultValue={busca}
            placeholder="Buscar por produto, cliente, telefone ou cupom..."
            className="input-field pl-9 py-2.5 text-sm w-full"
          />
        </div>
        <button type="submit" className="btn-primary py-2.5 text-sm">Buscar</button>
        {busca && (
          <Link
            href={{ pathname: "/admin/pedidos", query: { ...(status ? { status } : {}), ...(origem ? { origem } : {}), ...(vendorId ? { vendorId } : {}) } }}
            className="btn-outline py-2.5 text-sm"
          >
            Limpar
          </Link>
        )}
      </form>

      {/* Filtro por status */}
      <div className="flex flex-wrap gap-2 mb-3">
        {STATUS_LIST.map((s) => (
          <Link
            key={s || "all"}
            href={{ pathname: "/admin/pedidos", query: { ...(s ? { status: s } : {}), ...(origem ? { origem } : {}), ...(vendorId ? { vendorId } : {}), ...(busca ? { busca } : {}) } }}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-all ${
              status === s || (!s && !status)
                ? "bg-brand-700 text-white"
                : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
            }`}
          >
            {s ? ORDER_STATUS_LABELS[s] : "Todos"}
          </Link>
        ))}
      </div>

      {/* Filtro por origem */}
      <div className="flex flex-wrap gap-2 mb-2">
        {ORIGEM_LIST.map((o) => (
          <Link
            key={o.value || "all"}
            href={{ pathname: "/admin/pedidos", query: { ...(status ? { status } : {}), ...(o.value ? { origem: o.value } : {}), ...(busca ? { busca } : {}) } }}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-all ${
              (origem === o.value || (!o.value && !origem && !vendorId)) && !vendorId
                ? "bg-purple-700 text-white"
                : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
            }`}
          >
            {o.label}
          </Link>
        ))}
      </div>

      {/* Filtro por vendedor específico */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <span className="text-xs text-gray-400">Vendedor:</span>
        <Link
          href={{ pathname: "/admin/pedidos", query: { ...(status ? { status } : {}), ...(busca ? { busca } : {}) } }}
          className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            !vendorId ? "bg-gray-800 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
          }`}
        >
          Todos
        </Link>
        {vendors.map((v) => (
          <Link
            key={v.id}
            href={{ pathname: "/admin/pedidos", query: { ...(status ? { status } : {}), vendorId: v.id, ...(busca ? { busca } : {}) } }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
              vendorId === v.id ? "bg-gray-800 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
            }`}
          >
            {v.user.name}
          </Link>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider">Pedido</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider hidden md:table-cell">Cliente</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider">Origem</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider hidden sm:table-cell">Data</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider">Status</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider">Total</th>
                <th className="text-right px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-gray-400 text-sm">
                    Nenhum pedido encontrado.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr key={order.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-5 py-4">
                      <p className="font-bold text-gray-900 font-mono text-sm">#{order.id.slice(-8).toUpperCase()}</p>
                      <p className="text-xs text-gray-400">{order._count.items} {order._count.items === 1 ? "item" : "itens"}</p>
                    </td>
                    <td className="px-5 py-4 hidden md:table-cell">
                      <p className="text-sm font-medium text-gray-900">{order.user.name}</p>
                      {displayEmail(order.user.email) && <p className="text-xs text-gray-400">{order.user.email}</p>}
                    </td>
                    <td className="px-5 py-4">
                      {order.reseller ? (
                        <>
                          <span className="text-xs bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-lg block w-fit">Revendedor</span>
                          <p className="text-xs text-gray-400 mt-0.5">{order.reseller.user.name}</p>
                        </>
                      ) : order.vendor ? (
                        <>
                          <span className="text-xs bg-brand-50 text-brand-700 border border-brand-100 px-2 py-0.5 rounded-lg block w-fit">Vendedor</span>
                          <p className="text-xs text-gray-400 mt-0.5">{order.vendor.user.name}</p>
                        </>
                      ) : isManualSale(order.paymentMethod) ? (
                        <span className="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-lg block w-fit">Venda manual</span>
                      ) : (
                        <span className="text-xs text-gray-400">Site (direto)</span>
                      )}
                    </td>
                    <td className="px-5 py-4 hidden sm:table-cell">
                      <p className="text-sm text-gray-700">{formatDateTime(order.createdAt)}</p>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`badge text-xs ${ORDER_STATUS_COLORS[order.status]}`}>
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                      {order.status !== "PENDING" && order.status !== "CANCELLED" && !order.confirmedAt && (
                        <span className="block mt-1 text-[11px] font-semibold text-amber-700">
                          Aguardando aceite
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-bold text-gray-900 text-sm">{formatCurrency(order.total)}</p>
                      {order.couponCode && (
                        <span className="inline-block mt-1 text-[11px] font-mono font-bold bg-green-50 text-green-700 border border-green-200 px-1.5 py-px rounded">
                          {order.couponCode}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {order.status === "PREPARING" && (
                          <MarcarEnviadoButton orderId={order.id} hasTrackingCode={!!order.trackingCode} />
                        )}
                        <Link href={`/admin/pedidos/${order.id}`} className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline font-medium">
                          Detalhes <ChevronRight size={14} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-gray-100 text-sm">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="inline-flex items-center gap-1 text-brand-600 font-medium hover:underline">
                <ChevronLeft size={14} /> Anterior
              </Link>
            ) : <span />}
            <span className="text-gray-500">Página {page} de {totalPages}</span>
            {page < totalPages ? (
              <Link href={pageHref(page + 1)} className="inline-flex items-center gap-1 text-brand-600 font-medium hover:underline">
                Próxima <ChevronRight size={14} />
              </Link>
            ) : <span />}
          </div>
        )}
      </div>
    </div>
  );
}
