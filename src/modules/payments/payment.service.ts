import { timingSafeEqual } from "node:crypto";
import { logger } from "../../lib/logger";
import { AppError, GatewayRejectedError, GatewayUnavailableError, NotFoundError } from "../../lib/errors";
import type { PaymentGateway } from "./gateway/payment.gateway";
import { mapPagsmileStatus } from "./gateway/pagsmile.gateway";
import { DuplicateIdempotencyKeyError, type PaymentRepository } from "./payment.repository";
import type { ListFilters, NewPayment, Payment, PaymentEvent, PaymentStatus } from "./payment.types";
import { canTransition } from "./payment.types";

export interface PaymentServiceConfig {
  publicBaseUrl: string;
  webhookToken: string;
}

export class PaymentService {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly gateway: PaymentGateway,
    private readonly cfg: PaymentServiceConfig,
  ) {}

  /** Fluxo: salva PENDING -> chama o gateway -> PROCESSING (ou FAILED / mantém PENDING). */
  async create(data: NewPayment): Promise<{ payment: Payment; created: boolean }> {
    // Idempotência: a mesma Idempotency-Key devolve o pagamento já criado, sem cobrar de novo.
    if (data.idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(data.idempotencyKey);
      if (existing) return { payment: existing, created: false };
    }

    let payment: Payment;
    try {
      payment = await this.repo.insert(data);
    } catch (err) {
      if (err instanceof DuplicateIdempotencyKeyError && data.idempotencyKey) {
        // Duas requisições simultâneas com a mesma chave: a segunda cai aqui.
        const existing = await this.repo.findByIdempotencyKey(data.idempotencyKey);
        if (existing) return { payment: existing, created: false };
      }
      throw err;
    }
    await this.repo.addEvent(payment.id, "CREATED", null, "PENDING");

    try {
      const result = await this.gateway.createPayment({
        outTradeNo: payment.id,
        amount: (payment.amountCents / 100).toFixed(2),
        subject: payment.description,
        buyerId: payment.buyerId,
        customer: {
          name: payment.customerName,
          documentType: payment.documentType,
          documentNumber: payment.documentNumber,
        },
        notifyUrl: this.notifyUrl(),
      });
      await this.repo.addEvent(payment.id, "GATEWAY_SUBMITTED", "PENDING", null, {
        tradeNo: result.tradeNo,
        tradeStatus: result.tradeStatus,
      });
      const mapped = mapPagsmileStatus(result.tradeStatus) ?? "PROCESSING";
      const updated = await this.repo.transition(payment.id, mapped, {
        gatewayTradeNo: result.tradeNo,
        payUrl: result.payUrl,
        pixCopyPaste: result.pixCopyPaste,
      });
      if (updated) {
        await this.repo.addEvent(payment.id, "STATUS_SYNC", "PENDING", mapped);
      }
      // Se `updated` for null, um webhook já avançou o pagamento antes desta resposta chegar.
      const current = (await this.repo.findById(payment.id)) ?? payment;
      return { payment: current, created: true };
    } catch (err) {
      return this.handleCreateFailure(payment, err);
    }
  }

  private async handleCreateFailure(payment: Payment, err: unknown): Promise<never> {
    if (err instanceof GatewayRejectedError) {
      // O gateway respondeu e recusou: resultado conhecido, pagamento falhou.
      await this.repo.transition(payment.id, "FAILED", { failureReason: err.message });
      await this.repo.addEvent(payment.id, "GATEWAY_ERROR", "PENDING", "FAILED", {
        message: err.message,
        subCode: err.subCode,
      });
      logger.warn({ paymentId: payment.id, subCode: err.subCode }, "gateway recusou o pagamento");
      throw new AppError(422, "PAYMENT_REJECTED", `Pagamento recusado pelo gateway: ${err.message}`, {
        paymentId: payment.id,
      });
    }
    if (err instanceof GatewayUnavailableError) {
      // Resultado desconhecido (ex.: timeout): NÃO marcamos como falho para não perder uma
      // cobrança que pode ter sido criada. Fica PENDING e pode ser reconciliado via /sync.
      await this.repo.annotate(payment.id, { failureReason: err.message });
      await this.repo.addEvent(payment.id, "GATEWAY_ERROR", "PENDING", null, { message: err.message });
      logger.error({ paymentId: payment.id, err: err.message }, "gateway indisponível");
      throw new AppError(
        502,
        "GATEWAY_UNAVAILABLE",
        "Não foi possível confirmar o pagamento com o gateway. Consulte POST /payments/{id}/sync mais tarde.",
        { paymentId: payment.id },
      );
    }
    throw err;
  }

  async getById(id: string): Promise<Payment> {
    const payment = await this.repo.findById(id);
    if (!payment) throw new NotFoundError("Pagamento não encontrado");
    return payment;
  }

  async list(filters: ListFilters): Promise<{ items: Payment[]; total: number }> {
    return this.repo.list(filters);
  }

  async listEvents(id: string): Promise<PaymentEvent[]> {
    await this.getById(id);
    return this.repo.listEvents(id);
  }

  /** Consulta o gateway e atualiza o status local (reconciliação manual). */
  async sync(id: string): Promise<Payment> {
    const payment = await this.getById(id);
    return this.reconcile(payment, "STATUS_SYNC");
  }

  /**
   * Webhook da Pagsmile. A notificação NÃO é confiável por si só: usamos apenas o
   * out_trade_no dela e perguntamos o status real ao gateway (trade/query).
   * Retorna sempre sem erro para pagamentos desconhecidos, pois a Pagsmile reenviaria à toa.
   */
  async handleWebhook(rawBody: Record<string, unknown>): Promise<void> {
    const outTradeNo = typeof rawBody.out_trade_no === "string" ? rawBody.out_trade_no : null;
    if (!outTradeNo || !/^[0-9a-f-]{36}$/i.test(outTradeNo)) {
      logger.warn("webhook ignorado: out_trade_no ausente ou inválido");
      return;
    }
    const payment = await this.repo.findById(outTradeNo);
    if (!payment) {
      logger.warn({ outTradeNo }, "webhook para pagamento desconhecido");
      return;
    }
    await this.repo.addEvent(payment.id, "WEBHOOK", payment.status, null, {
      trade_no: rawBody.trade_no,
      trade_status: rawBody.trade_status,
    });
    await this.reconcile(payment, "WEBHOOK_VERIFIED");
  }

  private async reconcile(payment: Payment, eventType: string): Promise<Payment> {
    let remote;
    try {
      remote = await this.gateway.queryPayment(payment.id);
    } catch (err) {
      if (err instanceof GatewayUnavailableError) {
        throw new AppError(502, "GATEWAY_UNAVAILABLE", "Gateway indisponível para consulta de status");
      }
      throw err;
    }
    if (!remote) return payment;

    const target = mapPagsmileStatus(remote.tradeStatus);
    if (!target) {
      logger.warn({ paymentId: payment.id, status: remote.tradeStatus }, "status do gateway desconhecido");
      return payment;
    }
    // Idempotência: mesmo status, ou pagamento já em estado final, não altera nada.
    if (target === payment.status || !canTransition(payment.status, target)) {
      return payment;
    }
    const updated = await this.repo.transition(payment.id, target, {
      gatewayTradeNo: remote.tradeNo,
      failureReason: target === "FAILED" || target === "CANCELLED" ? `Gateway: ${remote.tradeStatus}` : null,
    });
    if (!updated) return (await this.repo.findById(payment.id)) ?? payment;
    await this.repo.addEvent(payment.id, eventType, payment.status, target);
    logger.info({ paymentId: payment.id, from: payment.status, to: target }, "status do pagamento atualizado");
    return updated;
  }

  isValidWebhookToken(token: unknown): boolean {
    if (typeof token !== "string") return false;
    const a = Buffer.from(token);
    const b = Buffer.from(this.cfg.webhookToken);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private notifyUrl(): string {
    const base = this.cfg.publicBaseUrl.replace(/\/$/, "");
    return `${base}/webhooks/pagsmile?token=${encodeURIComponent(this.cfg.webhookToken)}`;
  }
}

export type { PaymentStatus };
