import { createApp } from "./app";
import { loadEnv } from "./config/env";
import { createPool } from "./db/pool";
import { logger } from "./lib/logger";
import { PagsmileGateway } from "./modules/payments/gateway/pagsmile.gateway";
import { PgPaymentRepository } from "./modules/payments/payment.repository";
import { PaymentService } from "./modules/payments/payment.service";

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);

const gateway = new PagsmileGateway({
  baseUrl: env.PAGSMILE_BASE_URL,
  appId: env.PAGSMILE_APP_ID,
  securityKey: env.PAGSMILE_SECURITY_KEY,
  method: env.PAGSMILE_METHOD,
  timeoutMs: env.PAGSMILE_TIMEOUT_MS,
});

const service = new PaymentService(new PgPaymentRepository(pool), gateway, {
  publicBaseUrl: env.PUBLIC_BASE_URL,
  webhookToken: env.WEBHOOK_TOKEN,
});

const app = createApp({
  paymentService: service,
  apiKey: env.API_KEY,
  checkDatabase: async () => {
    await pool.query("SELECT 1");
  },
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, docs: `${env.PUBLIC_BASE_URL}/docs` }, "API no ar");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "encerrando");
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
