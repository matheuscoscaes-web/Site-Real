"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { X } from "lucide-react";
import { ROLETA_LABELS, ROLETA_VALIDADE_DIAS, type RoletaPremio } from "@/lib/roletaShared";

// Cada premio aparece 2x na roda (6 fatias de 60°), comecando no topo, sentido horario
const FATIAS: RoletaPremio[] = ["PIX10", "FRETE", "10X", "PIX10", "FRETE", "10X"];
const FATIA_GRAUS = 360 / FATIAS.length;
const CORES = ["#9b2255", "#1f1f1f", "#c23070", "#7a1a42", "#2d2d2d", "#b8860b"];
const TEXTO_FATIA: Record<RoletaPremio, [string, string]> = {
  PIX10: ["10% OFF", "no PIX"],
  FRETE: ["FRETE", "GRÁTIS"],
  "10X": ["10x SEM", "JUROS"],
};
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
      const idx = indices[Math.floor(Math.random() * indices.length)];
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-4" onClick={fechar}>
      <div
        className="bg-white rounded-3xl max-w-sm w-full p-6 text-center relative shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={fechar} disabled={girando} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 disabled:opacity-30" aria-label="Fechar">
          <X size={20} />
        </button>

        <h2 className="text-xl font-bold text-gray-900 mb-1" style={{ fontFamily: "Playfair Display, serif" }}>
          {premio ? "Parabéns! 🎉" : "Gire e ganhe um prêmio!"}
        </h2>
        <p className="text-sm text-gray-500 mb-5">
          {premio ? "Seu prêmio já está guardado e entra sozinho no checkout." : "Vale junto com os 50% OFF do site."}
        </p>

        {/* Roda */}
        <div className="relative mx-auto w-64 h-64 sm:w-72 sm:h-72 mb-5">
          {/* Ponteiro */}
          <div
            className="absolute left-1/2 -top-1 -translate-x-1/2 z-10 w-0 h-0"
            style={{ borderLeft: "14px solid transparent", borderRight: "14px solid transparent", borderTop: "26px solid #b8860b", filter: "drop-shadow(0 2px 2px rgba(0,0,0,.3))" }}
          />
          <div
            className="w-full h-full rounded-full border-[6px] border-[#b8860b] shadow-lg relative overflow-hidden"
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
                <div className="mt-5 sm:mt-6 text-white font-extrabold leading-tight text-[13px] sm:text-sm drop-shadow">
                  {TEXTO_FATIA[p][0]}<br />{TEXTO_FATIA[p][1]}
                </div>
              </div>
            ))}
          </div>
          {/* Miolo */}
          <button
            onClick={girar}
            disabled={girando || !!premio}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full bg-white border-4 border-[#b8860b] shadow-md font-extrabold text-brand-700 text-sm disabled:cursor-default"
          >
            {premio ? "🎁" : "GIRAR"}
          </button>
        </div>

        {erro && <p className="text-xs text-red-600 mb-3">{erro}</p>}

        {premio ? (
          <div className="space-y-3">
            <div className="bg-brand-50 text-brand-700 rounded-2xl py-3 px-4">
              <p className="text-xs uppercase tracking-wide font-semibold">Você ganhou</p>
              <p className="text-lg font-extrabold">{ROLETA_LABELS[premio]}</p>
            </div>
            <p className="text-xs text-gray-400">Válido por {ROLETA_VALIDADE_DIAS} dias neste navegador.</p>
            <Link href="/produtos" onClick={() => setShow(false)} className="btn-primary w-full">
              Aproveitar agora
            </Link>
          </div>
        ) : (
          <button onClick={girar} disabled={girando} className="btn-primary w-full">
            {girando ? "Girando..." : "Girar a roleta"}
          </button>
        )}
      </div>
    </div>
  );
}
