import { Router } from "express";
import { logger } from "../../lib/logger";
import { UnauthorizedError } from "../../lib/errors";
import { asyncHandler } from "../../middlewares/async-handler";
import type { PaymentService } from "./payment.service";

export function webhookRoutes(service: PaymentService): Router {
  const router = Router();

  // A Pagsmile exige HTTP 200 com o texto "success"; senão reenvia a notificação.
  router.post(
    "/pagsmile",
    asyncHandler(async (req, res) => {
      if (!service.isValidWebhookToken(req.query.token)) {
        throw new UnauthorizedError("Token de webhook inválido");
      }
      try {
        await service.handleWebhook((req.body ?? {}) as Record<string, unknown>);
      } catch (err) {
        // Falha temporária (ex.: gateway fora ao verificar): responder erro faz a Pagsmile reenviar.
        logger.error({ err }, "falha ao processar webhook");
        res.status(500).type("text/plain").send("error");
        return;
      }
      res.status(200).type("text/plain").send("success");
    }),
  );

  return router;
}
