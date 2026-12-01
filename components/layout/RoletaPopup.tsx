"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { X } from "lucide-react";
import { ROLETA_LABELS, ROLETA_VALIDADE_DIAS, type RoletaPremio } from "@/lib/roletaShared";

// Cada premio aparece 2x na roda (6 fatias de 60°), comecando no topo, sentido horario
const FATIAS: RoletaPremio[] = ["8X", "PIX5", "BRINDE", "8X", "PIX5", "BRINDE"];
const FATIA_GRAUS = 360 / FATIAS.length;
// Vermelho, verde e dourado de Natal
const CORES = ["#c8203d", "#1d4d36", "#c9973a", "#9e1230", "#26603f", "#b8862f"];
const TEXTO_FATIA: Record<RoletaPremio, [string, string]> = {
  "8X": ["8x SEM", "JUROS"],
  PIX5: ["5% OFF", "no PIX"],
  BRINDE: ["BRINDE", "SURPRESA"],
  PIX10: ["10% OFF", "no PIX"],
  "10X": ["10x SEM", "JUROS"],
};
const OURO = "#d9b15a";
const GIRO_MS = 4500;
// Fechou sem girar: volta a aparecer na proxima visita (nova aba/sessao)
const DISMISS_KEY = "roletaDismissed";
const SEM_POPUP = ["/checkout", "/login", "/cadastro", "/conta"];

export function RoletaPopup() {
  const pathname = usePathname();
  const bloqueado = SEM_POPUP.some((r) => pathname?.startsWith(r));
  const [show, setShow] = useState(false);
  const [rotacao, setRotacao] = useState(0);
  const [girando, setGirando] = useState(false);
  const [premio, setPremio] = useState<RoletaPremio | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (bloqueado) return;
    try { if (sessionStorage.getItem(DISMISS_KEY)) return; } catch {}
    let cancel = false;
    const timer = setTimeout(() => {
      fetch("/api/roleta")
        .then((r) => r.json())
        .then((d: { premio: RoletaPremio | null }) => { if (!cancel && !d.premio) setShow(true); })
        .catch(() => {});
    }, 1500);
    return () => { cancel = true; clearTimeout(timer); };
  }, [bloqueado]);

  function fechar() {
    if (girando) return;
    setShow(false);
    if (!premio) { try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch {} }
  }

  async function girar() {
    if (girando || premio) return;
    setErro("");
    setGirando(true);
    try {
      const res = await fetch("/api/roleta", { method: "POST" });
      const d = await res.json();
      if (!res.ok || !d.premio) throw new Error(d.error || "erro");
      const ganhou = d.premio as RoletaPremio;
      // Sorteia uma das 2 fatias do premio e para com o centro dela embaixo do ponteiro
      const indices = FATIAS.map((p, i) => (p === ganhou ? i : -1)).filter((i) => i >= 0);
      const idx = indices.length ? indices[Math.floor(Math.random() * indices.length)] : 0;
      const jitter = (Math.random() - 0.5) * (FATIA_GRAUS * 0.6);
      setRotacao(360 * 6 + (360 - (idx * FATIA_GRAUS + FATIA_GRAUS / 2)) + jitter);
      setTimeout(() => { setPremio(ganhou); setGirando(false); }, GIRO_MS + 200);
    } catch {
      setErro("Não conseguimos girar agora. Tente de novo.");
      setGirando(false);
    }
  }

  if (!show || bloqueado) return null;

  const gradiente = `conic-gradient(${FATIAS.map((_, i) => `${CORES[i]} ${i * FATIA_GRAUS}deg ${(i + 1) * FATIA_GRAUS}deg`).join(", ")})`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 px-4" onClick={fechar}>
      <div
        className="relative max-w-sm w-full overflow-hidden rounded-3xl text-center shadow-2xl"
        style={{ background: "radial-gradient(120% 90% at 50% 0%, #d8264a 0%, #a3102a 50%, #6e0a1b 100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Neve de fundo */}
        <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden
          style={{ backgroundImage: "radial-gradient(#fff 1px, transparent 1.5px), radial-gradient(#fff 1px, transparent 1.5px)", backgroundSize: "38px 38px, 26px 26px", backgroundPosition: "0 0, 13px 19px", maskImage: "linear-gradient(#000, transparent 55%)" }} />
        {/* Listra de bengala no topo */}
        <div className="h-2" style={{ background: "repeating-linear-gradient(135deg, #fff 0 10px, #c8203d 10px 20px)" }} aria-hidden />

        <button onClick={fechar} disabled={girando} className="absolute top-5 right-4 z-10 text-white/70 hover:text-white disabled:opacity-30" aria-label="Fechar">
          <X size={20} />
        </button>

        <div className="relative px-6 pt-5 pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.3em] mb-1" style={{ color: "#f1dca5" }}>🎄 Roleta de Natal</p>
          <h2 className="text-2xl font-bold text-white mb-1" style={{ fontFamily: "Playfair Display, serif" }}>
            {premio ? "Ho ho ho! Você ganhou 🎉" : "Gire e ganhe um presente!"}
          </h2>
          <p className="text-sm text-white/75 mb-5">
            {premio ? "Seu prêmio já está guardado e entra sozinho no checkout." : "Vale junto com os 50% OFF do site."}
          </p>

          {/* Roda */}
          <div className="relative mx-auto w-64 h-64 sm:w-72 sm:h-72 mb-5">
            {/* Ponteiro: estrela dourada */}
            <div className="absolute left-1/2 -top-3 -translate-x-1/2 z-10 text-3xl leading-none drop-shadow-[0_2px_2px_rgba(0,0,0,0.4)]" aria-hidden>⭐</div>
            <div
              className="absolute left-1/2 top-4 -translate-x-1/2 z-10 w-0 h-0"
              style={{ borderLeft: "10px solid transparent", borderRight: "10px solid transparent", borderTop: `18px solid ${OURO}` }}
              aria-hidden
            />
            {/* Aro com luzinhas */}
            <div className="absolute -inset-2 rounded-full" style={{ background: `conic-gradient(from 0deg, ${OURO}, #f1dca5, ${OURO}, #b8862f, ${OURO})` }} aria-hidden />
            {Array.from({ length: 16 }, (_, i) => (
              <span
                key={i}
                className="absolute w-2 h-2 rounded-full z-[1]"
                style={{
                  left: `calc(50% + ${Math.sin((i * Math.PI) / 8) * 51.5}% - 4px)`,
                  top: `calc(50% - ${Math.cos((i * Math.PI) / 8) * 51.5}% - 4px)`,
                  background: i % 2 ? "#fff6d5" : "#ff4d6a",
                  boxShadow: `0 0 6px 2px ${i % 2 ? "#fff6d5" : "#ff4d6a"}`,
                  animation: `natalBlink 1.4s ease-in-out ${i % 2 ? "-0.7s" : "0s"} infinite`,
                }}
                aria-hidden
              />
            ))}
            <div
              className="w-full h-full rounded-full shadow-[inset_0_0_0_3px_rgba(255,255,255,0.25)] relative overflow-hidden"
              style={{
                background: gradiente,
                transform: `rotate(${rotacao}deg)`,
                transition: girando ? `transform ${GIRO_MS}ms cubic-bezier(0.17, 0.67, 0.12, 0.99)` : "none",
              }}
            >
              {FATIAS.map((p, i) => (
                <div
                  key={i}
                  className="absolute inset-0 flex justify-center"
                  style={{ transform: `rotate(${i * FATIA_GRAUS + FATIA_GRAUS / 2}deg)` }}
                >
                  <div className="mt-6 sm:mt-7 text-white font-extrabold leading-tight text-[12px] sm:text-[13px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">
                    {TEXTO_FATIA[p][0]}<br />{TEXTO_FATIA[p][1]}
                  </div>
                </div>
              ))}
            </div>
            {/* Miolo */}
            <button
              onClick={girar}
              disabled={girando || !!premio}
              className="absolute left-1/2 top-1/2 z-[2] -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full bg-white shadow-md font-extrabold text-[#b3122e] text-sm disabled:cursor-default"
              style={{ border: `4px solid ${OURO}` }}
            >
              {premio ? "🎁" : "GIRAR"}
            </button>
          </div>

          {erro && <p className="text-xs text-white bg-black/20 rounded-lg py-1.5 mb-3">{erro}</p>}

          {premio ? (
            <div className="space-y-3">
              <div className="rounded-2xl py-3 px-4 bg-white text-[#8a0d23]">
                <p className="text-xs uppercase tracking-wide font-semibold text-[#1d4d36]">Seu presente de Natal</p>
                <p className="text-lg font-extrabold">{ROLETA_LABELS[premio]}</p>
                {premio === "BRINDE" && <p className="text-xs text-gray-500 mt-0.5">Vai junto no seu próximo pedido 🎁</p>}
              </div>
              <p className="text-xs text-white/60">Válido por {ROLETA_VALIDADE_DIAS} dias neste navegador.</p>
              <Link
                href="/produtos"
                onClick={() => setShow(false)}
                className="inline-flex w-full items-center justify-center rounded-full py-3 font-bold text-[#6e0a1b] shadow-md active:scale-[0.97] transition-transform"
                style={{ background: "linear-gradient(135deg, #f6e3b0 0%, #d9b15a 100%)" }}
              >
                Escolher meus presentes
              </Link>
            </div>
          ) : (
            <button
              onClick={girar}
              disabled={girando}
              className="inline-flex w-full items-center justify-center rounded-full py-3 font-bold text-[#6e0a1b] shadow-md active:scale-[0.97] transition-transform disabled:opacity-70"
              style={{ background: "linear-gradient(135deg, #f6e3b0 0%, #d9b15a 100%)" }}
            >
              {girando ? "Girando..." : "Girar a roleta 🎄"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
