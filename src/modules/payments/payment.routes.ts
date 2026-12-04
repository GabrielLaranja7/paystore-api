import { Router } from "express";
import { asyncHandler } from "../../middlewares/async-handler";
import { parseOrThrow } from "../../middlewares/validate";
import { idempotencyKeySchema, createPaymentSchema, idParamSchema, listQuerySchema, toNewPayment } from "./payment.schemas";
import { presentEvent, presentPayment } from "./payment.presenter";
import type { PaymentService } from "./payment.service";

export function paymentRoutes(service: PaymentService): Router {
  const router = Router();

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const input = parseOrThrow(createPaymentSchema, req.body);
      const rawKey = req.header("idempotency-key");
      const key = rawKey ? parseOrThrow(idempotencyKeySchema, rawKey) : null;
      const { payment, created } = await service.create(toNewPayment(input, key));
      // 201 quando criou; 200 quando a Idempotency-Key devolveu um pagamento já existente.
      res.status(created ? 201 : 200).json(presentPayment(payment));
    }),
  );

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const filters = parseOrThrow(listQuerySchema, req.query);
      const { items, total } = await service.list(filters);
      res.json({
        data: items.map(presentPayment),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.ceil(total / filters.limit),
        },
      });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = parseOrThrow(idParamSchema, req.params);
      res.json(presentPayment(await service.getById(id)));
    }),
  );

  router.get(
    "/:id/events",
    asyncHandler(async (req, res) => {
      const { id } = parseOrThrow(idParamSchema, req.params);
      res.json({ data: (await service.listEvents(id)).map(presentEvent) });
    }),
  );

  router.post(
    "/:id/sync",
    asyncHandler(async (req, res) => {
      const { id } = parseOrThrow(idParamSchema, req.params);
      res.json(presentPayment(await service.sync(id)));
    }),
  );

  return router;
}
