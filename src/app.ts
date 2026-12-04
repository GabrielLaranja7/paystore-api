import express, { type Express } from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { logger } from "./lib/logger";
import { apiKeyAuth } from "./middlewares/auth";
import { errorHandler, notFoundHandler } from "./middlewares/error-handler";
import { openApiSpec } from "./docs/openapi";
import { paymentRoutes } from "./modules/payments/payment.routes";
import { webhookRoutes } from "./modules/payments/webhook.routes";
import type { PaymentService } from "./modules/payments/payment.service";

export interface AppDeps {
  paymentService: PaymentService;
  apiKey: string;
  checkDatabase: () => Promise<void>;
}

// Fábrica do app: recebe as dependências, o que permite testar sem banco nem rede.
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    pinoHttp({
      logger,
      // A query do webhook carrega o token: nunca vai para o log.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: String(req.url).split("?")[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(express.json({ limit: "50kb" }));

  app.get("/health", async (_req, res) => {
    try {
      await deps.checkDatabase();
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });

  app.get("/docs.json", (_req, res) => res.json(openApiSpec));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec, { customSiteTitle: "PayStore API" }));

  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        error: { code: "RATE_LIMITED", message: "Muitas requisições, tente novamente em instantes" },
      }),
  });

  app.use("/payments", limiter, apiKeyAuth(deps.apiKey), paymentRoutes(deps.paymentService));
  app.use("/webhooks", webhookRoutes(deps.paymentService));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
