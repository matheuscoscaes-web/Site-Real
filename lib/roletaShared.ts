/** Constantes da roleta que o navegador tambem usa (sem crypto). */
export const ROLETA_PREMIOS = ["PIX10", "FRETE", "10X"] as const;
export type RoletaPremio = (typeof ROLETA_PREMIOS)[number];

export const ROLETA_COOKIE = "roleta_premio";
export const ROLETA_VALIDADE_DIAS = 7;

export const ROLETA_PIX_PERCENT = 10;
export const ROLETA_MAX_PARCELAS = 10;

export const ROLETA_LABELS: Record<RoletaPremio, string> = {
  PIX10: "10% OFF no PIX",
  FRETE: "Frete grátis",
  "10X": "Até 10x sem juros",
};

export function isRoletaPremio(v: unknown): v is RoletaPremio {
  return typeof v === "string" && (ROLETA_PREMIOS as readonly string[]).includes(v);
}
