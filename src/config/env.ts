import "dotenv/config";
import { z } from "zod";

// Toda configuração e todo segredo vêm de variáveis de ambiente.
// Se algo estiver faltando ou inválido, o processo falha logo na inicialização.
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.string().default("info"),
  PUBLIC_BASE_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  API_KEY: z.string().min(16, "API_KEY precisa ter ao menos 16 caracteres"),
  WEBHOOK_TOKEN: z.string().min(16, "WEBHOOK_TOKEN precisa ter ao menos 16 caracteres"),
  PAGSMILE_BASE_URL: z.string().url().default("https://gateway-test.pagsmile.com"),
  PAGSMILE_APP_ID: z.string().min(1),
  PAGSMILE_SECURITY_KEY: z.string().min(1),
  PAGSMILE_METHOD: z.string().default("PIX"),
  PAGSMILE_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Variáveis de ambiente inválidas:\n${problems}`);
  }
  return parsed.data;
}
