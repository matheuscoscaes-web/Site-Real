-- Roleta de premios. So adiciona coisas novas, nao mexe em nada existente.

-- Premio usado no pedido (PIX10, FRETE ou 10X)
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "roletaPremio" TEXT;

-- Premio preso a conta do cliente
CREATE TABLE IF NOT EXISTS "roleta_premios" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "premio"    TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "roleta_premios_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "roleta_premios_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "roleta_premios_userId_key" ON "roleta_premios"("userId");
