"use client";

import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useCartStore } from "@/store/cartStore";
import { useCouponStore, toActiveCoupon } from "@/store/couponStore";
import { useMounted } from "@/lib/useMounted";
import { useFlashSale } from "@/components/layout/BlackMode";
import { formatCurrency, formatCpf, isValidCpf, getMaxInstallments, carrinhoLiberaFreteGratis, carrinhoTemProdutoFreteGratis } from "@/lib/utils";
import { buscarEnderecoPorCEP, FreteOption } from "@/lib/frete";
import { loadPrefill, savePrefill, formatCep } from "@/lib/checkoutPrefill";
import { NO_DISCOUNT } from "@/lib/black";
import { ROLETA_LABELS, roletaMaxParcelas, roletaPixPercent, type RoletaPremio } from "@/lib/roletaShared";
import {
  Lock, ChevronDown, ChevronUp, Check, Loader2, Tag, X, AlertCircle, Copy, CheckCheck, Truck,
} from "lucide-react";

const MercadoPagoBrick = dynamic(
  () => import("./MercadoPagoBrick").then((m) => m.MercadoPagoBrick),
  { ssr: false, loading: () => <div className="py-8 text-center text-gray-400 text-sm">Carregando checkout seguro...</div> }
);

interface Address {
  name: string; cpf: string; street: string; number: string; complement: string;
  district: string; city: string; state: string; zipCode: string;
}

const STORE_PICKUP_ADDRESS: Address = {
  name: "Retirada na loja",
  cpf: "",
  street: "Rua Desembargador Omar Dutra",
  number: "60",
  complement: "",
  district: "",
  city: "",
  state: "",
  zipCode: "",
};

interface SavedAddress extends Address {
  id: string;
  isDefault: boolean;
}

interface PixData {
  orderId: string;
  qrCode: string;
  qrCodeBase64: string;
}

interface BoletoData {
  orderId: string;
  url: string;
  code: string;
}

export default function CheckoutPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { items: cartItems, clearCart } = useCartStore();
  const mounted = useMounted();
  // Depois que o pagamento sai, o carrinho é limpo — mas a tela continua mostrando
  // o que a pessoa comprou. Antes o resumo zerava e ela era jogada pro carrinho vazio,
  // e parecia golpe ("paguei e meu carrinho sumiu").
  const [itensPedido, setItensPedido] = useState<typeof cartItems | null>(null);
  const items = itensPedido ?? cartItems;
  const subtotal = () => items.reduce((s, i) => s + i.price * i.quantity, 0);
  const eligibleSubtotal = () => items.reduce((s, i) => (i.cupomElegivel !== false ? s + i.price * i.quantity : s), 0);
  function fecharCarrinho() {
    setItensPedido((atual) => atual ?? cartItems);
    clearCart();
  }

  const [step, setStep] = useState(1);
  const [deliveryType, setDeliveryType] = useState<"ENTREGA" | "RETIRADA">("ENTREGA");
  const [coupon, setCoupon] = useState({
    code: "", input: "", discountType: "PERCENT" as "PERCENT" | "FIXED", discountValue: 0,
    loading: false, error: "", applied: false, freeShipping: false,
  });
  const [address, setAddress] = useState<Address>({ name: "Casa", cpf: "", street: "", number: "", complement: "", district: "", city: "", state: "", zipCode: "" });
  const [cpfError, setCpfError] = useState("");
  const [loadingCep, setLoadingCep] = useState(false);
  const [shippingOptions, setShippingOptions] = useState<FreteOption[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<FreteOption | null>(null);
  const [loadingFrete, setLoadingFrete] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [orderSummaryOpen, setOrderSummaryOpen] = useState(false);
  const [isFirstPurchase, setIsFirstPurchase] = useState(false);
  const flashSale = useFlashSale();
  const [erro, setErro] = useState("");
  const [pixData, setPixData] = useState<PixData | null>(null);
  const [boletoData, setBoletoData] = useState<BoletoData | null>(null);
  const [copied, setCopied] = useState(false);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [paymentTab, setPaymentTab] = useState<"PIX" | "CARD">("PIX");
  const [pixDireto, setPixDireto] = useState<{ qrCode: string; qrBase64: string } | null>(null);
  const [loadingPixDireto, setLoadingPixDireto] = useState(false);
  const [pixCpf, setPixCpf] = useState("");
  const [pixCpfError, setPixCpfError] = useState("");
  const [preferredInstallments, setPreferredInstallments] = useState(1);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | "new" | null>(null);
  const [trocandoEndereco, setTrocandoEndereco] = useState(false);
  const [enderecosCarregados, setEnderecosCarregados] = useState(false);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const [freteApiError, setFreteApiError] = useState(false);
  // Compra sem login
  const [guest, setGuest] = useState({ name: "", email: "", phone: "" });
  const [guestError, setGuestError] = useState("");
  const [guestToken, setGuestToken] = useState<string | null>(null);
  // Premio da roleta (o servidor confere pelo cookie assinado)
  const [roletaPremio, setRoletaPremio] = useState<RoletaPremio | null>(null);

  useEffect(() => {
    fetch("/api/roleta")
      .then((r) => r.json())
      .then((d: { premio: RoletaPremio | null }) => setRoletaPremio(d.premio ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Navegador interno do WhatsApp/Instagram/Facebook às vezes perde a sessão de
    // login no meio do checkout — orienta a pessoa a abrir no navegador de verdade.
    setInAppBrowser(/FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(navigator.userAgent));
  }, []);

  const sub = subtotal();
  const couponAmount = coupon.applied
    ? (coupon.discountType === "FIXED" ? Math.min(coupon.discountValue, eligibleSubtotal()) : (eligibleSubtotal() * coupon.discountValue) / 100)
    : 0;
  // Frete grátis do cupom não vale pra pedido só de acessórios/calçados (servidor aplica a mesma regra)
  const freteGratisCupom = coupon.freeShipping && carrinhoLiberaFreteGratis(items);
  // Produto com frete grátis (admin) libera o frete do pedido todo, com ou sem cupom
  const freteGratis = freteGratisCupom || carrinhoTemProdutoFreteGratis(items);
  const effectiveShipping = deliveryType === "RETIRADA" || freteGratis ? 0 : (selectedShipping?.price ?? 0);
  const total = sub - couponAmount + effectiveShipping;
  // Roleta de desconto no PIX (5%): sobre os produtos (ja com cupom), sem o frete
  const pixPercent = roletaPixPercent(roletaPremio);
  const pixDiscount = pixPercent > 0 ? Math.round(Math.max(0, sub - couponAmount) * pixPercent) / 100 : 0;
  const pixTotal = total - pixDiscount;
  const maxInstallments = Math.max(roletaMaxParcelas(roletaPremio), getMaxInstallments(total));

  useEffect(() => {
    // Com pedido já criado, nunca manda pro carrinho (ele é limpo depois do pagamento)
    if (items.length === 0 && !currentOrderId && status !== "loading") router.push("/carrinho");
  }, [status, items.length, currentOrderId, router]);

  // Se o total cair (cupom, troca de frete...) e a pessoa tiver escolhido mais
  // parcelas do que o novo limite permite, reduz pro maximo ainda valido.
  useEffect(() => {
    setPreferredInstallments((p) => Math.min(p, maxInstallments));
  }, [maxInstallments]);

  useEffect(() => {
    if (status !== "authenticated") return;
    fetch("/api/pedidos/primeiro-desconto")
      .then((r) => r.json())
      .then((d: { isFirstPurchase: boolean }) => setIsFirstPurchase(d.isFirstPurchase))
      .catch(() => {});
  }, [status]);

  // Só carrega o endereço salvo uma vez: sem o guard, a revalidação de sessão do NextAuth
  // (ex: ao voltar o foco pra aba) refaz esse fetch e sobrescreve o que a pessoa digitou
  // em "Usar outro endereço" com o endereço padrão salvo.
  // Sem login não tem endereço salvo: volta com os dados de contato da última
  // vez e já começa com o CEP que a pessoa digitou no carrinho
  useEffect(() => {
    if (status !== "unauthenticated" || enderecosCarregados) return;
    setEnderecosCarregados(true);
    const prefill = loadPrefill();
    if (prefill.guest) setGuest(prefill.guest);
    if (prefill.deliveryType === "RETIRADA") setDeliveryType("RETIRADA");
    const cepCarrinho = (prefill.cep ?? "").replace(/\D/g, "");
    if (cepCarrinho.length === 8) preencherPorCep(formatCep(cepCarrinho), prefill.freteId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, enderecosCarregados]);

  useEffect(() => {
    if (status !== "authenticated" || enderecosCarregados) return;
    fetch("/api/clientes/me/enderecos")
      .then((r) => r.json())
      .then(async (raw: SavedAddress[]) => {
        setEnderecosCarregados(true);
        const prefill = loadPrefill();
        if (prefill.deliveryType === "RETIRADA") setDeliveryType("RETIRADA");
        const cepCarrinho = (prefill.cep ?? "").replace(/\D/g, "");

        // O endereço fixo de "Retirada na loja" também fica salvo na conta, mas não é
        // endereço de entrega — se aparecesse aqui, escondia o formulário de CEP.
        const data = Array.isArray(raw) ? raw.filter((a) => a.name !== "Retirada na loja" && a.zipCode) : [];
        if (data.length === 0) {
          // Sem endereço salvo: já começa com o CEP que a pessoa digitou no carrinho
          if (cepCarrinho.length === 8) await preencherPorCep(formatCep(cepCarrinho), prefill.freteId);
          return;
        }
        setSavedAddresses(data);
        // Prefere o endereço salvo com o mesmo CEP usado no carrinho; senão, o padrão
        const def =
          data.find((a) => a.zipCode.replace(/\D/g, "") === cepCarrinho) ?? data.find((a) => a.isDefault) ?? data[0];
        setSelectedAddressId(def.id);
        setAddress({ name: def.name, cpf: def.cpf ?? "", street: def.street, number: def.number, complement: def.complement ?? "", district: def.district, city: def.city, state: def.state, zipCode: def.zipCode });

        // O endereço padrão carrega sozinho, mas sem isso o frete nunca era calculado
        // pra ele: a pessoa via "nenhuma opção de frete disponível" sem ter feito nada de errado.
        await fetchFreteOptions(def.zipCode, prefill.freteId);
      })
      .catch(() => setEnderecosCarregados(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, enderecosCarregados]);

  useEffect(() => {
    // Cupom vindo do carrinho/link (?cupom=) ou ativado no menu do site
    const params = new URLSearchParams(window.location.search);
    const code = params.get("cupom") || useCouponStore.getState().coupon?.code;
    if (!code) return;
    fetch(`/api/cupom?code=${encodeURIComponent(code)}&subtotal=${subtotal()}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.valid) {
          setCoupon((p) => ({ ...p, applied: true, code: code.toUpperCase(), discountType: data.discountType, discountValue: data.discountValue, freeShipping: !!data.freeShipping, error: "" }));
          useCouponStore.getState().setCoupon(toActiveCoupon(code, data));
        } else if (data.error) {
          setCoupon((p) => ({ ...p, input: code.toUpperCase(), error: data.error }));
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Confere o pagamento periodicamente enquanto o QR Code do PIX estiver na tela,
  // pra confirmar o pedido mesmo se o webhook do Mercado Pago não avisar a tempo.
  useEffect(() => {
    if (!pixDireto || !currentOrderId) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/pedidos/${currentOrderId}/verificar-pagamento`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderToken: guestToken }),
        });
        const data = await res.json();
        if (data.status === "PAID") {
          fecharCarrinho();
          router.push(`/checkout/sucesso?pedido=${currentOrderId}`);
        }
      } catch { /* tenta de novo no próximo ciclo */ }
    }, 5000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixDireto, currentOrderId, guestToken, router]);

  if (status === "loading" || !mounted) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin text-brand-700" size={40} />
      </div>
    );
  }

  async function fetchFreteOptions(cep: string, preferId?: number) {
    setLoadingFrete(true);
    setShippingOptions([]);
    setSelectedShipping(null);
    setFreteApiError(false);
    try {
      const res = await fetch("/api/frete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cep, totalItems: items.reduce((s, i) => s + i.quantity, 0) }),
      });
      const data = await res.json();
      if (Array.isArray(data)) {
        setShippingOptions(data);
        // Já deixa escolhido o frete do carrinho (ou o mais barato) — um clique a menos
        const escolhido = (data as FreteOption[]).find((o) => o.id === preferId) ?? data[0] ?? null;
        setSelectedShipping(escolhido);
        savePrefill({ cep: formatCep(cep), freteId: escolhido?.id });
      } else {
        setFreteApiError(true);
      }
    } catch {
      setFreteApiError(true);
    } finally {
      setLoadingFrete(false);
    }
  }

  async function handleSelectSavedAddress(id: string) {
    setSelectedAddressId(id);
    setTrocandoEndereco(false);
    const addr = savedAddresses.find((a) => a.id === id);
    if (!addr) return;
    setAddress((p) => ({ name: addr.name, cpf: addr.cpf || p.cpf, street: addr.street, number: addr.number, complement: addr.complement ?? "", district: addr.district, city: addr.city, state: addr.state, zipCode: addr.zipCode }));
    setCpfError("");
    if (addr.zipCode) await fetchFreteOptions(addr.zipCode);
  }

  // Com o CEP completo, busca rua/bairro/cidade e o frete ao mesmo tempo
  async function preencherPorCep(cep: string, preferFreteId?: number) {
    if (cep.replace(/\D/g, "").length !== 8) return;
    setAddress((p) => ({ ...p, zipCode: cep }));
    setLoadingCep(true);
    const endereco = buscarEnderecoPorCEP(cep)
      .then((data) => setAddress((p) => ({ ...p, street: data.street || p.street, district: data.district || p.district, city: data.city || p.city, state: data.state || p.state })))
      .catch(() => { /* mantém o que a pessoa digitou */ })
      .finally(() => setLoadingCep(false));
    await Promise.all([endereco, fetchFreteOptions(cep, preferFreteId)]);
  }

  function escolherEntrega(tipo: "ENTREGA" | "RETIRADA") {
    setDeliveryType(tipo);
    savePrefill({ deliveryType: tipo });
  }

  async function applyCoupon(codigo = coupon.input) {
    if (!codigo.trim()) return;
    setCoupon((p) => ({ ...p, input: codigo.toUpperCase(), loading: true, error: "" }));
    const res = await fetch(`/api/cupom?code=${encodeURIComponent(codigo.trim())}&subtotal=${sub}`);
    const data = await res.json();
    if (data.valid) {
      setCoupon((p) => ({ ...p, loading: false, applied: true, code: codigo.trim().toUpperCase(), discountType: data.discountType, discountValue: data.discountValue, freeShipping: !!data.freeShipping, error: "" }));
      useCouponStore.getState().setCoupon(toActiveCoupon(codigo, data));
    } else {
      setCoupon((p) => ({ ...p, loading: false, error: data.error || "Cupom inválido", applied: false, discountValue: 0, freeShipping: false }));
    }
  }

  async function handleGoToPayment() {
    if (!session) {
      const phoneDigits = guest.phone.replace(/\D/g, "");
      const problema =
        guest.name.trim().length < 3 ? "Digite seu nome completo."
        : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email.trim()) ? "Digite um e-mail válido."
        : phoneDigits.length < 10 || phoneDigits.length > 11 ? "Digite um WhatsApp válido com DDD."
        : "";
      setGuestError(problema);
      if (problema) {
        // Os dados de contato ficam no topo, longe do botão: leva a pessoa até o erro
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      savePrefill({ guest });
    }
    if (deliveryType === "ENTREGA") {
      if (!address.street || !address.number || !address.city || !address.state || !address.zipCode) {
        alert("Preencha todos os campos obrigatórios.");
        return;
      }
      const cpfDigits = address.cpf.replace(/\D/g, "");
      if (!isValidCpf(cpfDigits)) {
        setCpfError(cpfDigits.length !== 11 ? "O CPF tem 11 números — confira se faltou algum." : "Esse CPF não existe — confira se não trocou algum número.");
        return;
      }
      if (!selectedShipping) {
        alert("Selecione uma opção de frete.");
        return;
      }
    }

    setProcessing(true);
    setErro("");

    try {
      const orderRes = await fetch("/api/pedidos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: deliveryType === "RETIRADA" ? STORE_PICKUP_ADDRESS : address,
          addressId: deliveryType === "ENTREGA" && selectedAddressId && selectedAddressId !== "new" ? selectedAddressId : undefined,
          paymentMethod: "MERCADOPAGO",
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, price: i.price, color: i.color, size: i.size })),
          subtotal: sub,
          shipping: effectiveShipping,
          total,
          couponCode: coupon.applied ? coupon.code : null,
          shippingServiceId: deliveryType === "RETIRADA" ? null : (selectedShipping?.id ?? null),
          shippingService: deliveryType === "RETIRADA" ? "Retirada no balcão" : (selectedShipping?.name ?? null),
          shippingCarrier: deliveryType === "RETIRADA" ? "Loja" : (selectedShipping?.company ?? null),
          ...(session ? {} : { guest, previousGuestOrder: loadPrefill().lastGuestOrder }),
        }),
      });

      if (!orderRes.ok) {
        if (orderRes.status === 401) {
          setErro("Sua sessão expirou. Recarregue a página e faça login novamente.");
        } else {
          const data = await orderRes.json().catch(() => null);
          setErro(data?.error || `Erro ao registrar pedido (${orderRes.status}). Tente novamente.`);
        }
        return;
      }
      const order = await orderRes.json();
      setCurrentOrderId(order.id);
      // O premio que vale e o da conta (pode ser outro se a pessoa ja tinha girado em outro aparelho)
      setRoletaPremio(order.roletaPremio ?? null);
      if (order.guestToken) {
        setGuestToken(order.guestToken);
        savePrefill({ lastGuestOrder: { id: order.id, token: order.guestToken } });
      }
      // CPF já foi digitado no endereço: o PIX não precisa pedir de novo
      const cpfConhecido = pixCpf || (deliveryType === "ENTREGA" ? address.cpf : "");
      if (cpfConhecido) setPixCpf(cpfConhecido);
      setStep(2);
      // Já abre com o QR Code pronto: muita gente chegava aqui e desistia antes de
      // clicar em "Gerar QR Code" (ficavam vários pedidos repetidos sem pagamento)
      if (paymentTab === "PIX" && isValidCpf(cpfConhecido.replace(/\D/g, ""))) {
        gerarPixDireto({ orderId: order.id, token: order.guestToken ?? guestToken, cpf: cpfConhecido });
      }
    } catch {
      setErro("Erro de conexão ao registrar pedido. Verifique sua internet e tente novamente.");
    } finally {
      setProcessing(false);
    }
  }

  async function handlePaymentSubmit(formData: Record<string, unknown>) {
    if (!currentOrderId) return;
    setErro("");

    try {
      const res = await fetch("/api/mercadopago/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formData, orderId: currentOrderId, total, orderToken: guestToken }),
      });

      const data = await res.json();

      if (data.status === "approved") {
        fecharCarrinho();
        router.push(`/checkout/sucesso?pedido=${currentOrderId}`);
      } else if (data.status === "pending" && data.qrCode) {
        fecharCarrinho();
        setPixData({ orderId: currentOrderId, qrCode: data.qrCode, qrCodeBase64: data.qrCodeBase64 });
        setStep(3);
      } else if (data.status === "pending" && data.boletoUrl) {
        fecharCarrinho();
        setBoletoData({ orderId: currentOrderId, url: data.boletoUrl, code: data.boletoCode ?? "" });
        setStep(3);
      } else if (data.status === "in_process") {
        fecharCarrinho();
        router.push(`/checkout/sucesso?pedido=${currentOrderId}`);
      } else if (data.error) {
        setErro(data.error);
      } else {
        setErro("Pagamento não aprovado. Verifique os dados e tente com outro cartão ou método.");
      }
    } catch {
      setErro("Erro ao processar pagamento. Tente novamente.");
    }
  }

  async function gerarPixDireto(dados?: { orderId: string; token: string | null; cpf: string }) {
    const orderId = dados?.orderId ?? currentOrderId;
    const token = dados ? dados.token : guestToken;
    if (!orderId) return;
    const cpfDigits = (dados?.cpf ?? pixCpf).replace(/\D/g, "");
    if (!isValidCpf(cpfDigits)) {
      setPixCpfError(cpfDigits.length !== 11 ? "O CPF tem 11 números — confira se faltou algum." : "Esse CPF não existe — confira se não trocou algum número.");
      return;
    }
    setPixCpfError("");
    setLoadingPixDireto(true);
    setErro("");
    try {
      const res = await fetch("/api/pix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ valor: total, orderId, cpf: cpfDigits, orderToken: token }),
      });
      const data = await res.json();
      if (data.qrCode) setPixDireto(data);
      else setErro(data.error ?? "Erro ao gerar PIX");
    } catch { setErro("Erro ao gerar PIX. Tente novamente."); } finally { setLoadingPixDireto(false); }
  }

  async function copyPix(text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  }

  const steps = [
    { n: 1, label: "Endereço" },
    { n: 2, label: "Pagamento" },
    { n: 3, label: "Confirmação" },
  ];

  return (
    <div className="container-main py-8 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <Link href="/" className="text-xl font-bold text-brand-700 tracking-tight" style={{ fontFamily: "Playfair Display, serif" }}>
          Hearts Couro
        </Link>
        <div className="flex items-center gap-1 text-xs text-gray-400">
          <Lock size={12} /> Compra Segura
        </div>
      </div>

      {/* Steps */}
      <div className="flex items-center justify-center mb-8">
        {steps.map((s, i) => (
          <div key={s.n} className="flex items-center">
            <div className="flex flex-col items-center">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                step > s.n ? "bg-green-500 text-white" : step === s.n ? "bg-brand-700 text-white" : "bg-gray-200 text-gray-500"
              }`}>
                {step > s.n ? <Check size={16} /> : s.n}
              </div>
              <span className={`text-xs mt-1 ${step === s.n ? "text-brand-700 font-semibold" : "text-gray-400"}`}>{s.label}</span>
            </div>
            {i < steps.length - 1 && (
              <div className={`w-16 md:w-24 h-0.5 mx-2 mb-4 transition-all ${step > s.n ? "bg-green-500" : "bg-gray-200"}`} />
            )}
          </div>
        ))}
      </div>

      {inAppBrowser && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-6 flex items-start gap-3">
          <AlertCircle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-800 text-sm">Abra no seu navegador para finalizar a compra</p>
            <p className="text-xs text-amber-700 mt-0.5">
              Você abriu esse link pelo WhatsApp ou Instagram. Esse navegador interno pode dar erro ao registrar o pedido.
              Toque nos <span className="font-semibold">três pontinhos (⋮)</span> ou no ícone de compartilhar no topo da tela e escolha <span className="font-semibold">&quot;Abrir no navegador&quot;</span> (Chrome ou Safari).
            </p>
          </div>
        </div>
      )}

      {step === 1 && !coupon.applied && !flashSale && !NO_DISCOUNT && (
        <div className="bg-brand-50 border-2 border-brand-200 rounded-2xl px-5 py-4 mb-6 flex flex-col sm:flex-row sm:items-center gap-3">
          <span className="text-3xl">🎄</span>
          <div className="flex-1">
            <p className="font-bold text-brand-800 text-base">
              Use o cupom <span className="font-mono text-lg bg-white border-2 border-dashed border-brand-400 text-brand-700 px-2 py-0.5 rounded-lg mx-0.5">NATAL</span>
            </p>
            <p className="text-sm text-brand-700 mt-1">
              Digite <b>NATAL</b> no campo de cupom e ganhe <b>40% de desconto + frete grátis</b>.
            </p>
          </div>
          <button type="button" onClick={() => applyCoupon("NATAL")} className="btn-primary text-sm py-2.5 px-5 whitespace-nowrap">
            Aplicar NATAL
          </button>
        </div>
      )}

      {erro && (
        <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-4 mb-6 flex items-center gap-3">
          <AlertCircle size={18} className="text-red-600 flex-shrink-0" />
          <p className="text-sm text-red-700">{erro}</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2">

          {/* Passo 1: Endereço + Cupom */}
          {step === 1 && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
              {/* Sem login: só os dados de contato, sem criar senha */}
              {!session && (
                <div className="mb-6 pb-6 border-b border-gray-100">
                  <div className="flex items-baseline justify-between gap-3 mb-4">
                    <h2 className="text-xl font-bold text-gray-900">Seus dados</h2>
                    <Link
                      href={`/login?redirect=${encodeURIComponent(`/checkout${typeof window !== "undefined" ? window.location.search : ""}`)}`}
                      className="text-brand-700 text-xs font-semibold whitespace-nowrap hover:underline"
                    >
                      Já tem conta? Entrar
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <label className="label">Nome completo *</label>
                      <input
                        className="input-field"
                        autoComplete="name"
                        value={guest.name}
                        onChange={(e) => { setGuest((p) => ({ ...p, name: e.target.value })); setGuestError(""); }}
                      />
                    </div>
                    <div>
                      <label className="label">E-mail *</label>
                      <input
                        type="email"
                        className="input-field"
                        autoComplete="email"
                        value={guest.email}
                        onChange={(e) => { setGuest((p) => ({ ...p, email: e.target.value })); setGuestError(""); }}
                        placeholder="seu@email.com"
                      />
                    </div>
                    <div>
                      <label className="label">WhatsApp *</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        className="input-field"
                        autoComplete="tel"
                        value={guest.phone}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, "").slice(0, 11);
                          const formatted = v.length > 7
                            ? `(${v.slice(0, 2)}) ${v.slice(2, v.length - 4)}-${v.slice(-4)}`
                            : v.length > 2
                            ? `(${v.slice(0, 2)}) ${v.slice(2)}`
                            : v;
                          setGuest((p) => ({ ...p, phone: formatted }));
                          setGuestError("");
                        }}
                        placeholder="(00) 00000-0000"
                      />
                    </div>
                  </div>
                  {guestError && <p className="text-xs text-red-600 mt-2">{guestError}</p>}
                  <p className="text-xs text-gray-400 mt-2">Não precisa criar senha. Enviamos a confirmação e o rastreio para esse e-mail.</p>
                </div>
              )}

              <h2 className="text-xl font-bold text-gray-900 mb-4">Como você quer receber?</h2>

              {/* Primeiro a forma de entrega: quem retira na loja não precisa preencher endereço */}
              <div className="grid grid-cols-2 gap-2 mb-6">
                {([
                  { tipo: "ENTREGA", titulo: "Receber em casa", sub: "PAC ou SEDEX" },
                  { tipo: "RETIRADA", titulo: "Retirar na loja", sub: "Grátis" },
                ] as const).map((o) => (
                  <button
                    key={o.tipo}
                    type="button"
                    onClick={() => escolherEntrega(o.tipo)}
                    className={`text-left border-2 rounded-xl px-4 py-3 transition-all ${
                      deliveryType === o.tipo ? "border-brand-700 bg-brand-50" : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                      {deliveryType === o.tipo && <Check size={14} className="text-brand-700" />} {o.titulo}
                    </p>
                    <p className={`text-xs ${o.tipo === "RETIRADA" ? "text-green-600 font-semibold" : "text-gray-400"}`}>{o.sub}</p>
                  </button>
                ))}
              </div>

              {deliveryType === "RETIRADA" && (
                <div className="mb-6 bg-gray-50 rounded-xl px-4 py-3 text-sm text-gray-700">
                  <p className="font-semibold text-gray-900">Retirada na loja</p>
                  <p className="text-xs text-gray-500 mt-0.5">Rua Desembargador Omar Dutra, 60 — avisamos por e-mail quando estiver pronto para retirada.</p>
                </div>
              )}

              {deliveryType === "ENTREGA" && (<>
              {/* Endereço salvo: card compacto com opção de trocar */}
              {savedAddresses.length > 0 && !trocandoEndereco && (() => {
                const atual = savedAddresses.find((a) => a.id === selectedAddressId) ?? savedAddresses[0];
                return (
                  <div className="mb-5 border-2 border-brand-700 bg-brand-50 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
                    <div className="text-sm">
                      <p className="font-semibold text-gray-900">{atual.name}</p>
                      <p className="text-gray-500 text-xs">{atual.street}, {atual.number}{atual.complement ? `, ${atual.complement}` : ""} — {atual.district}, {atual.city}/{atual.state} — CEP {atual.zipCode}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTrocandoEndereco(true)}
                      className="text-brand-700 text-xs font-semibold whitespace-nowrap hover:underline"
                    >
                      Trocar endereço
                    </button>
                  </div>
                );
              })()}

              {/* Endereços salvos */}
              {savedAddresses.length > 0 && trocandoEndereco && (
                <div className="mb-5">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="label mb-0">Endereços salvos</label>
                    <button
                      type="button"
                      onClick={() => {
                        const aindaValido = savedAddresses.some((a) => a.id === selectedAddressId);
                        if (aindaValido) setTrocandoEndereco(false);
                        else {
                          const padrao = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
                          handleSelectSavedAddress(padrao.id);
                        }
                      }}
                      className="text-gray-400 text-xs font-semibold hover:underline"
                    >
                      Cancelar
                    </button>
                  </div>
                  <div className="space-y-2">
                    {savedAddresses.map((addr) => (
                      <label
                        key={addr.id}
                        className={`flex items-start gap-3 border-2 rounded-xl px-4 py-3 cursor-pointer transition-all ${
                          selectedAddressId === addr.id
                            ? "border-brand-700 bg-brand-50"
                            : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <input
                          type="radio"
                          name="savedAddress"
                          checked={selectedAddressId === addr.id}
                          onChange={() => handleSelectSavedAddress(addr.id)}
                          className="accent-brand-700 mt-0.5"
                        />
                        <div className="text-sm">
                          <p className="font-semibold text-gray-900">{addr.name}</p>
                          <p className="text-gray-500 text-xs">{addr.street}, {addr.number}{addr.complement ? `, ${addr.complement}` : ""} — {addr.district}, {addr.city}/{addr.state} — CEP {addr.zipCode}</p>
                        </div>
                      </label>
                    ))}
                    <label
                      className={`flex items-center gap-3 border-2 rounded-xl px-4 py-3 cursor-pointer transition-all ${
                        selectedAddressId === "new"
                          ? "border-brand-700 bg-brand-50"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="savedAddress"
                        checked={selectedAddressId === "new"}
                        onChange={() => { setSelectedAddressId("new"); setAddress((p) => ({ name: "Casa", cpf: p.cpf, street: "", number: "", complement: "", district: "", city: "", state: "", zipCode: "" })); setShippingOptions([]); setSelectedShipping(null); }}
                        className="accent-brand-700"
                      />
                      <span className="text-sm font-semibold text-gray-700">Usar outro endereço</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Formulário (sempre visível para edição) */}
              {(selectedAddressId === "new" || savedAddresses.length === 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                <div>
                  <label className="label">CEP *</label>
                  <div className="relative">
                    <input
                      className="input-field pr-10"
                      value={address.zipCode}
                      onChange={(e) => {
                        const novo = formatCep(e.target.value);
                        // Completou o CEP: preenche o endereço e calcula o frete na hora
                        if (novo.length === 9 && novo !== address.zipCode) preencherPorCep(novo);
                        else setAddress((p) => ({ ...p, zipCode: novo }));
                      }}
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      maxLength={9}
                    />
                    {loadingCep && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-gray-400" size={16} />}
                  </div>
                </div>
                <div>
                  <label className="label">Identificação</label>
                  <input className="input-field" value={address.name} onChange={(e) => setAddress((p) => ({ ...p, name: e.target.value }))} placeholder="Casa, Trabalho..." />
                </div>
                <div className="md:col-span-2">
                  <label className="label">Rua / Logradouro *</label>
                  <input className="input-field" value={address.street} onChange={(e) => setAddress((p) => ({ ...p, street: e.target.value }))} placeholder="Rua das Flores" />
                </div>
                <div>
                  <label className="label">Número *</label>
                  <input className="input-field" value={address.number} onChange={(e) => setAddress((p) => ({ ...p, number: e.target.value }))} placeholder="123" />
                </div>
                <div>
                  <label className="label">Complemento</label>
                  <input className="input-field" value={address.complement} onChange={(e) => setAddress((p) => ({ ...p, complement: e.target.value }))} placeholder="Apto 45..." />
                </div>
                <div>
                  <label className="label">Bairro *</label>
                  <input className="input-field" value={address.district} onChange={(e) => setAddress((p) => ({ ...p, district: e.target.value }))} placeholder="Centro" />
                </div>
                <div>
                  <label className="label">Cidade *</label>
                  <input className="input-field" value={address.city} onChange={(e) => setAddress((p) => ({ ...p, city: e.target.value }))} placeholder="São Paulo" />
                </div>
                <div>
                  <label className="label">Estado *</label>
                  <select className="input-field" value={address.state} onChange={(e) => setAddress((p) => ({ ...p, state: e.target.value }))}>
                    <option value="">Selecione...</option>
                    {["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"].map((uf) => (
                      <option key={uf} value={uf}>{uf}</option>
                    ))}
                  </select>
                </div>
              </div>
              )}

              {/* CPF do destinatário (sempre visível, independe do endereço escolhido) */}
              <div className="mb-6">
                <label className="label">CPF do destinatário *</label>
                <input
                  inputMode="numeric"
                  className="input-field max-w-xs"
                  value={address.cpf}
                  onChange={(e) => {
                    const formatted = formatCpf(e.target.value);
                    setAddress((p) => ({ ...p, cpf: formatted }));
                    setCpfError("");
                  }}
                  placeholder="000.000.000-00"
                  autoComplete="off"
                />
                {cpfError && <p className="text-xs text-red-600 mt-1">{cpfError}</p>}
                <p className="text-xs text-gray-400 mt-1">Necessário para emitir a etiqueta de envio.</p>
              </div>

              {/* Frete */}
              <div className="mb-6 border-t border-gray-100 pt-5">
                  <p className="label mb-3 flex items-center gap-2">
                    <Truck size={15} className="text-brand-700" /> Frete
                  </p>

                  <div className="space-y-2">
                    {loadingFrete && (
                      <div className="flex items-center gap-2 text-sm text-gray-400 px-1 py-1">
                        <Loader2 size={15} className="animate-spin" /> Calculando frete...
                      </div>
                    )}

                    {!loadingFrete && freteApiError && address.zipCode.replace(/\D/g, "").length === 8 && (
                      <div className="flex items-center justify-between gap-2 text-sm text-red-500 px-1">
                        <span>Não foi possível calcular o frete agora.</span>
                        <button
                          type="button"
                          onClick={() => fetchFreteOptions(address.zipCode)}
                          className="text-brand-700 font-semibold whitespace-nowrap hover:underline"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    )}

                    {!loadingFrete && !freteApiError && shippingOptions.length === 0 && address.zipCode.replace(/\D/g, "").length === 8 && (
                      <p className="text-sm text-red-500 px-1">Nenhuma opção de frete disponível para este CEP.</p>
                    )}

                    {!loadingFrete && shippingOptions.length === 0 && address.zipCode.replace(/\D/g, "").length < 8 && (
                      <p className="text-sm text-gray-400 px-1">Digite o CEP acima para ver as opções de PAC e SEDEX.</p>
                    )}

                    {!loadingFrete && shippingOptions.map((opt) => (
                      <label
                        key={opt.id}
                        className={`flex items-center justify-between gap-3 border-2 rounded-xl px-4 py-3 cursor-pointer transition-all ${
                          deliveryType === "ENTREGA" && selectedShipping?.id === opt.id
                            ? "border-brand-700 bg-brand-50"
                            : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="frete"
                            checked={deliveryType === "ENTREGA" && selectedShipping?.id === opt.id}
                            onChange={() => { setSelectedShipping(opt); savePrefill({ freteId: opt.id }); }}
                            className="accent-brand-700"
                          />
                          <div>
                            <p className="text-sm font-semibold text-gray-900">
                              {opt.fallback ? opt.customerLabel : `${opt.company} — ${opt.name}`}
                            </p>
                            <p className="text-xs text-gray-400">Prazo: até {opt.days} {opt.days === 1 ? "dia útil" : "dias úteis"}</p>
                          </div>
                        </div>
                        <span className={`text-sm font-bold flex-shrink-0 ${freteGratis ? "text-green-600" : "text-gray-900"}`}>
                          {freteGratis ? "Grátis" : formatCurrency(opt.price)}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </>)}

              {/* Cupom */}
              <div className={`mb-6 border-t border-gray-100 pt-5${NO_DISCOUNT ? " hidden" : ""}`}>
                <p className="label mb-1.5">Cupom de desconto</p>
                {coupon.applied ? (
                  <div className="flex items-center justify-between bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Tag size={16} className="text-green-600" />
                      <span className="font-mono font-bold text-green-700">{coupon.code}</span>
                      <span className="text-sm text-green-600">
                        — {coupon.discountType === "FIXED" ? formatCurrency(coupon.discountValue) : `${coupon.discountValue}%`} de desconto{freteGratisCupom && " + frete grátis"}
                      </span>
                    </div>
                    <button onClick={() => { setCoupon({ code: "", input: "", discountType: "PERCENT", discountValue: 0, loading: false, error: "", applied: false, freeShipping: false }); useCouponStore.getState().clearCoupon(); }} className="text-gray-400 hover:text-red-500" aria-label="Remover cupom">
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      className="input-field flex-1 min-w-0 uppercase font-mono"
                      placeholder="Ex: JOAO10"
                      value={coupon.input}
                      onChange={(e) => setCoupon((p) => ({ ...p, input: e.target.value.toUpperCase(), error: "" }))}
                      onKeyDown={(e) => e.key === "Enter" && applyCoupon()}
                    />
                    <button onClick={() => applyCoupon()} disabled={coupon.loading} className="btn-outline px-4 flex-shrink-0">
                      {coupon.loading ? <Loader2 size={16} className="animate-spin" /> : "Aplicar"}
                    </button>
                  </div>
                )}
                {coupon.error && <p className="text-xs text-red-600 mt-1.5">{coupon.error}</p>}
              </div>

              <button
                onClick={handleGoToPayment}
                disabled={processing}
                className="btn-primary w-full"
              >
                {processing ? <><Loader2 size={16} className="animate-spin" /> Aguarde...</> : "Ir para pagamento"}
              </button>
            </div>
          )}

          {/* Passo 2: Forma de pagamento */}
          {step === 2 && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
              <h2 className="text-xl font-bold text-gray-900 mb-1">Forma de pagamento</h2>

              <div className="p-4 bg-gray-50 rounded-xl mb-5 text-sm text-gray-700">
                {deliveryType === "RETIRADA" ? (
                  <>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Retirada na loja</p>
                    Rua Desembargador Omar Dutra, 60
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Endereço de entrega</p>
                    {address.street}, {address.number}{address.complement && `, ${address.complement}`} — {address.district}
                    <br />{address.city}/{address.state} — CEP {address.zipCode}
                  </>
                )}
                <button onClick={() => setStep(1)} className="block text-xs text-brand-600 underline mt-1">Alterar</button>
              </div>

              {/* Abas */}
              <div className="flex gap-2 mb-6">
                <button
                  onClick={() => { setPaymentTab("PIX"); setPixDireto(null); }}
                  className={`flex-1 py-3 rounded-xl font-semibold text-sm border-2 transition-all ${
                    paymentTab === "PIX" ? "border-brand-700 bg-brand-50 text-brand-700" : "border-gray-200 text-gray-500 hover:border-gray-300"
                  }`}
                >
                  PIX
                </button>
                <button
                  onClick={() => setPaymentTab("CARD")}
                  className={`flex-1 py-3 rounded-xl font-semibold text-sm border-2 transition-all ${
                    paymentTab === "CARD" ? "border-brand-700 bg-brand-50 text-brand-700" : "border-gray-200 text-gray-500 hover:border-gray-300"
                  }`}
                >
                  Cartão / Boleto
                </button>
              </div>

              {/* PIX direto */}
              {paymentTab === "PIX" && (
                <div className="text-center">
                  {!pixDireto && (
                    <div className="space-y-4">
                      <p className="text-sm text-gray-600">
                        {pixDiscount > 0 && (
                          <span className="block mb-1 text-green-600 font-semibold">🎡 Prêmio da roleta: {pixPercent}% OFF no PIX (-{formatCurrency(pixDiscount)})</span>
                        )}
                        Pague <span className="font-bold text-gray-900">{formatCurrency(pixTotal)}</span> via PIX. A confirmação é automática — não precisa mandar comprovante.
                      </p>
                      <div className="text-left max-w-xs mx-auto">
                        <label className="label">CPF do titular *</label>
                        <input
                          className="input-field"
                          value={pixCpf}
                          onChange={(e) => {
                            const formatted = formatCpf(e.target.value);
                            setPixCpf(formatted);
                            setPixCpfError("");
                          }}
                          placeholder="000.000.000-00"
                          inputMode="numeric"
                          autoComplete="off"
                        />
                        {pixCpfError && <p className="text-xs text-red-600 mt-1">{pixCpfError}</p>}
                      </div>
                      <button
                        onClick={() => gerarPixDireto()}
                        disabled={loadingPixDireto}
                        className="btn-primary gap-2"
                      >
                        {loadingPixDireto ? <><Loader2 size={16} className="animate-spin" /> Gerando...</> : "Gerar QR Code PIX"}
                      </button>
                    </div>
                  )}

                  {pixDireto && (
                    <div className="space-y-4">
                      <div className="flex justify-center">
                        <img
                          src={`data:image/png;base64,${pixDireto.qrBase64}`}
                          alt="QR Code PIX"
                          className="w-52 h-52 rounded-2xl border-4 border-gray-100"
                        />
                      </div>
                      <p className="text-sm font-semibold text-gray-700">
                        Valor: <span className="text-brand-700">{formatCurrency(pixTotal)}</span>
                      </p>
                      {currentOrderId && (
                        <p className="text-xs text-gray-400">
                          Pedido <span className="font-mono font-semibold text-gray-600">#{currentOrderId.slice(-8).toUpperCase()}</span> já registrado — depois do pagamento você vai direto pra página do pedido.
                        </p>
                      )}
                      <p className="text-xs text-gray-500 mb-1">Ou copie o código PIX (copia e cola):</p>
                      <div className="bg-gray-50 rounded-xl px-4 py-3 text-xs font-mono text-gray-700 break-all text-left">
                        {pixDireto.qrCode}
                      </div>
                      <button onClick={() => copyPix(pixDireto.qrCode)} className="btn-outline gap-2">
                        {copied ? <><CheckCheck size={16} /> Copiado!</> : <><Copy size={16} /> Copiar código PIX</>}
                      </button>
                      <p className="text-xs text-gray-400 mt-2 flex items-center justify-center gap-1.5">
                        <Loader2 size={12} className="animate-spin" /> Verificando pagamento automaticamente...
                      </p>
                      <button onClick={() => { fecharCarrinho(); router.push(`/checkout/sucesso?pedido=${currentOrderId}`); }} className="btn-primary w-full mt-2">
                        Já paguei — ver meu pedido
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Cartão / Boleto via Mercado Pago */}
              {paymentTab === "CARD" && (
                <>
                  <div className="mb-4 p-4 bg-gray-50 rounded-xl">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Parcelamento no cartão — em até {maxInstallments}x sem juros</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {Array.from({ length: maxInstallments }, (_, i) => i + 1).map((n) => (
                        <label
                          key={n}
                          className={`flex items-center justify-between gap-2 border-2 rounded-lg px-3 py-2 cursor-pointer transition-all text-sm ${
                            preferredInstallments === n ? "border-brand-700 bg-brand-50" : "border-gray-200 bg-white hover:border-gray-300"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <input
                              type="radio"
                              name="preferredInstallments"
                              checked={preferredInstallments === n}
                              onChange={() => setPreferredInstallments(n)}
                              className="accent-brand-700"
                            />
                            {n}x
                          </span>
                          <span className="font-semibold text-gray-900">{formatCurrency(total / n)}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-gray-400 mt-2">
                      O formulário abaixo já abre com {preferredInstallments}x selecionado. Se o seu banco não liberar essa quantidade de parcelas para o cartão, o próprio formulário avisa.
                    </p>
                  </div>
                  <MercadoPagoBrick
                    amount={total}
                    installments={preferredInstallments}
                    onSubmit={handlePaymentSubmit}
                    onError={() => setErro("Erro no componente de pagamento. Tente recarregar a página.")}
                  />
                </>
              )}
            </div>
          )}

          {/* Passo 3: PIX ou Boleto pendente */}
          {step === 3 && pixData && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm text-center">
              <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check size={32} className="text-green-600" />
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mb-1" style={{ fontFamily: "Playfair Display, serif" }}>
                Pedido registrado!
              </h2>
              <p className="text-gray-500 text-sm mb-1">Pague o PIX abaixo para confirmar sua compra.</p>
              <p className="text-xs text-gray-400 mb-6">
                Pedido <span className="font-mono font-semibold text-gray-600">#{pixData.orderId.slice(-8).toUpperCase()}</span> — seus itens estão guardados nele (por isso o carrinho fica vazio).
              </p>

              {pixData.qrCodeBase64 && (
                <div className="flex justify-center mb-4">
                  <img
                    src={`data:image/png;base64,${pixData.qrCodeBase64}`}
                    alt="QR Code PIX"
                    className="w-48 h-48 border-4 border-gray-100 rounded-2xl"
                  />
                </div>
              )}

              <p className="text-xs text-gray-500 mb-2">Ou copie o código PIX:</p>
              <div className="bg-gray-50 rounded-xl px-4 py-3 text-xs font-mono text-gray-700 break-all mb-3">
                {pixData.qrCode}
              </div>
              <button
                onClick={() => copyPix(pixData.qrCode)}
                className="btn-primary gap-2 mb-6"
              >
                {copied ? <><CheckCheck size={16} /> Copiado!</> : <><Copy size={16} /> Copiar código PIX</>}
              </button>

              <p className="text-xs text-gray-400 mb-4">O pagamento é confirmado automaticamente após o PIX ser pago.</p>

              <Link href={`/checkout/sucesso?pedido=${pixData.orderId}`} className="btn-outline w-full justify-center">
                Acompanhar pedido
              </Link>
            </div>
          )}

          {step === 3 && boletoData && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm text-center">
              <div className="w-16 h-16 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check size={32} className="text-yellow-600" />
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mb-1" style={{ fontFamily: "Playfair Display, serif" }}>
                Boleto gerado!
              </h2>
              <p className="text-gray-500 text-sm mb-1">Pague o boleto até o vencimento para confirmar sua compra.</p>
              <p className="text-xs text-gray-400 mb-6">
                Pedido <span className="font-mono font-semibold text-gray-600">#{boletoData.orderId.slice(-8).toUpperCase()}</span> — seus itens estão guardados nele (por isso o carrinho fica vazio).
              </p>

              {boletoData.code && (
                <>
                  <div className="bg-gray-50 rounded-xl px-4 py-3 text-xs font-mono text-gray-700 break-all mb-3">
                    {boletoData.code}
                  </div>
                  <button onClick={() => copyPix(boletoData.code)} className="btn-outline gap-2 mb-4">
                    {copied ? <><CheckCheck size={16} /> Copiado!</> : <><Copy size={16} /> Copiar código</>}
                  </button>
                </>
              )}

              {boletoData.url && (
                <a href={boletoData.url} target="_blank" rel="noopener noreferrer" className="btn-primary w-full justify-center mb-4">
                  Abrir boleto para imprimir
                </a>
              )}

              <Link href={`/checkout/sucesso?pedido=${boletoData.orderId}`} className="btn-outline w-full justify-center">
                Acompanhar pedido
              </Link>
            </div>
          )}
        </div>

        {/* Resumo lateral */}
        <div>
          <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden sticky top-24">
            <button
              className="w-full flex items-center justify-between p-4 font-bold text-gray-900 lg:cursor-default"
              onClick={() => setOrderSummaryOpen(!orderSummaryOpen)}
            >
              <span>Resumo ({items.length} {items.length === 1 ? "item" : "itens"})</span>
              <span className="lg:hidden">{orderSummaryOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
            </button>

            <div className={`${orderSummaryOpen ? "block" : "hidden"} lg:block`}>
              <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3 max-h-64 overflow-y-auto">
                {items.map((item) => (
                  <div key={item.id} className="flex gap-3">
                    <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-gray-50 flex-shrink-0">
                      <Image src={item.image} alt={item.name} fill className="object-cover" />
                      <span className="absolute -top-1 -right-1 bg-brand-700 text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                        {item.quantity}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-900 line-clamp-2">{item.name}</p>
                      {item.color && <p className="text-[10px] text-gray-400">{item.color}</p>}
                    </div>
                    <p className="text-xs font-bold text-gray-900">{formatCurrency(item.price * item.quantity)}</p>
                  </div>
                ))}
              </div>

              <div className="px-4 pb-4 border-t border-gray-100 pt-3 space-y-2 text-sm">
                <div className="flex justify-between text-gray-600">
                  <span>Subtotal</span><span>{formatCurrency(sub)}</span>
                </div>
                {coupon.applied && (
                  <div className="flex justify-between text-green-600 font-medium">
                    <span>Cupom {coupon.code} ({coupon.discountType === "FIXED" ? formatCurrency(coupon.discountValue) : `${coupon.discountValue}%`})</span>
                    <span>-{formatCurrency(couponAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-gray-600">
                  <span>
                    {deliveryType === "RETIRADA"
                      ? "Retirada na loja"
                      : `Frete${selectedShipping ? ` (${selectedShipping.company} ${selectedShipping.name})` : ""}`}
                  </span>
                  <span className={freteGratis || deliveryType === "RETIRADA" ? "text-green-600 font-medium" : ""}>
                    {freteGratis || deliveryType === "RETIRADA"
                      ? "Grátis"
                      : selectedShipping
                      ? formatCurrency(selectedShipping.price)
                      : "—"}
                  </span>
                </div>
                <div className="border-t border-gray-100 pt-2 flex justify-between font-bold text-gray-900 text-base">
                  <span>Total</span><span>{formatCurrency(total)}</span>
                </div>
                {pixDiscount > 0 && (
                  <div className="flex justify-between text-green-600 font-semibold">
                    <span>Total no PIX (-{pixPercent}%)</span><span>{formatCurrency(pixTotal)}</span>
                  </div>
                )}
                {roletaPremio && (
                  <p className="text-xs text-brand-700 bg-brand-50 rounded-lg px-3 py-2">🎡 Prêmio da roleta: <strong>{ROLETA_LABELS[roletaPremio]}</strong>{roletaPremio === "BRINDE" && " (vai junto no seu pedido 🎁)"}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
