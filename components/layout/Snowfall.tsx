/**
 * Neve caindo de leve na campanha de Natal. So CSS (sem JS rodando), posicoes
 * fixas pra nao dar diferenca entre servidor e navegador. Nao bloqueia clique
 * e some pra quem pediu "reduzir movimento" no aparelho.
 */
const FLAKES = Array.from({ length: 26 }, (_, i) => {
  // Pseudo-aleatorio deterministico
  const r = (n: number) => ((Math.sin(i * 97.13 + n * 13.7) + 1) / 2);
  return {
    left: `${(r(1) * 100).toFixed(2)}%`,
    size: 4 + Math.round(r(2) * 6),
    duration: 11 + Math.round(r(3) * 12),
    delay: -Math.round(r(4) * 20),
    drift: Math.round((r(5) - 0.5) * 80),
    opacity: (0.35 + r(6) * 0.5).toFixed(2),
  };
});

export function Snowfall() {
  return (
    <div className="natal-snow" aria-hidden>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="natal-flake"
          style={{
            left: f.left,
            width: f.size,
            height: f.size,
            opacity: Number(f.opacity),
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            ["--drift" as string]: `${f.drift}px`,
          }}
        />
      ))}
    </div>
  );
}
