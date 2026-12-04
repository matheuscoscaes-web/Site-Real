/** Constantes da roleta que o navegador tambem usa (sem crypto). */

/** Premios que a roleta sorteia hoje (campanha de Natal). */
export const ROLETA_PREMIOS_SORTEIO = ["8X", "PIX5", "BRINDE"] as const;

/**
 * Todos os premios aceitos. PIX10 e 10X sao da roleta antiga: nao saem mais no
 * sorteio, mas quem ja ganhou continua com o premio valendo ate expirar.
 */
export const ROLETA_PREMIOS = [...ROLETA_PREMIOS_SORTEIO, "PIX10", "10X"] as const;
export type RoletaPremio = (typeof ROLETA_PREMIOS)[number];

export const ROLETA_COOKIE = "roleta_premio";
export const ROLETA_VALIDADE_DIAS = 7;

export const ROLETA_LABELS: Record<RoletaPremio, string> = {
  "8X": "Até 8x sem juros",
  PIX5: "5% OFF no PIX",
  BRINDE: "Brinde surpresa exclusivo",
  PIX10: "5% OFF no PIX", // premio antigo: o desconto no PIX agora e sempre 5%
  "10X": "Até 8x sem juros", // premio antigo: a roleta agora libera no maximo 8x
};

/** % de desconto no PIX que o premio da (0 se nao for premio de PIX). */
export function roletaPixPercent(premio: string | null | undefined): number {
  // O desconto da roleta no PIX e 5%. O PIX10 (roleta antiga) tambem passa a dar 5%.
  if (premio === "PIX5" || premio === "PIX10") return 5;
  return 0;
}

/** Parcelas sem juros que o premio libera (0 se nao for premio de parcelamento). */
export function roletaMaxParcelas(premio: string | null | undefined): number {
  // O 10X (roleta antiga) tambem passa a liberar 8x
  if (premio === "8X" || premio === "10X") return 8;
  return 0;
}

export function isRoletaPremio(v: unknown): v is RoletaPremio {
  return typeof v === "string" && (ROLETA_PREMIOS as readonly string[]).includes(v);
}
