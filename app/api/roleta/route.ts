import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import {
  ROLETA_COOKIE,
  ROLETA_VALIDADE_DIAS,
  encodeRoletaCookie,
  resolveRoletaPremio,
  salvarRoletaNaConta,
  sortearPremio,
  type RoletaAtiva,
} from "@/lib/roleta";

/** Deixa o cookie do navegador igual ao premio que vale (ex: o da conta, vindo de outro aparelho). */
function comCookie(res: NextResponse, ativa: RoletaAtiva): NextResponse {
  res.cookies.set(ROLETA_COOKIE, encodeRoletaCookie(ativa.premio, ativa.expiresAt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(ativa.expiresAt),
  });
  return res;
}

/** Premio que vale pra esta pessoa (null se ainda nao girou ou expirou). */
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const ativa = await resolveRoletaPremio(session?.user.id, request.cookies.get(ROLETA_COOKIE)?.value);
  if (!ativa) return NextResponse.json({ premio: null });
  return comCookie(NextResponse.json({ premio: ativa.premio, expiresAt: ativa.expiresAt }), ativa);
}

/** Gira a roleta. Se ja tiver premio valendo (no navegador ou na conta), devolve o mesmo. */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user.id ?? null;
  const ativa = await resolveRoletaPremio(userId, request.cookies.get(ROLETA_COOKIE)?.value);
  if (ativa) return comCookie(NextResponse.json({ premio: ativa.premio, expiresAt: ativa.expiresAt, jaGirou: true }), ativa);

  // Limite folgado: clientes de celular costumam dividir o mesmo IP da operadora
  if (!rateLimit(`roleta:${getClientIp(request.headers)}`, 60, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Muitas tentativas. Tente mais tarde." }, { status: 429 });
  }

  const nova: RoletaAtiva = {
    premio: sortearPremio(),
    expiresAt: Date.now() + ROLETA_VALIDADE_DIAS * 24 * 60 * 60 * 1000,
  };
  if (userId) await salvarRoletaNaConta(userId, nova.premio, nova.expiresAt);
  return comCookie(NextResponse.json({ ...nova, jaGirou: false }), nova);
}
