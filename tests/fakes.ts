import { randomUUID } from "node:crypto";
import { GatewayRejectedError, GatewayUnavailableError } from "../src/lib/errors";
import type {
  CreateGatewayPaymentInput,
  GatewayPaymentResult,
  GatewayQueryResult,
  PaymentGateway,
} from "../src/modules/payments/gateway/payment.gateway";
import {
  DuplicateIdempotencyKeyError,
  type PaymentRepository,
  type StatusUpdate,
} from "../src/modules/payments/payment.repository";
import {
  ALLOWED_TRANSITIONS,
  type ListFilters,
  type NewPayment,
  type Payment,
  type PaymentEvent,
  type PaymentStatus,
} from "../src/modules/payments/payment.types";

export class InMemoryRepo implements PaymentRepository {
  payments = new Map<string, Payment>();
  events: PaymentEvent[] = [];

  async insert(d: NewPayment): Promise<Payment> {
    if (d.idempotencyKey && [...this.payments.values()].some((p) => p.idempotencyKey === d.idempotencyKey)) {
      throw new DuplicateIdempotencyKeyError();
    }
    const now = new Date();
    const p: Payment = {
      id: randomUUID(),
      amountCents: d.amountCents,
      currency: "BRL",
      description: d.description,
      buyerId: d.buyerId,
      customerName: d.customerName,
      documentType: d.documentType,
      documentNumber: d.documentNumber,
      status: "PENDING",
      gatewayTradeNo: null,
      payUrl: null,
      pixCopyPaste: null,
      failureReason: null,
      idempotencyKey: d.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(p.id, p);
    return { ...p };
  }
  async findById(id: string) {
    const p = this.payments.get(id);
    return p ? { ...p } : null;
  }
  async findByIdempotencyKey(key: string) {
    const p = [...this.payments.values()].find((x) => x.idempotencyKey === key);
    return p ? { ...p } : null;
  }
  async list(f: ListFilters) {
    let items = [...this.payments.values()];
    if (f.status) items = items.filter((p) => p.status === f.status);
    if (f.buyerId) items = items.filter((p) => p.buyerId === f.buyerId);
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const total = items.length;
    return { items: items.slice((f.page - 1) * f.limit, f.page * f.limit), total };
  }
  async transition(id: string, to: PaymentStatus, u: StatusUpdate = {}) {
    const p = this.payments.get(id);
    if (!p || !ALLOWED_TRANSITIONS[p.status].includes(to)) return null;
    p.status = to;
    p.gatewayTradeNo = u.gatewayTradeNo ?? p.gatewayTradeNo;
    p.payUrl = u.payUrl ?? p.payUrl;
    p.pixCopyPaste = u.pixCopyPaste ?? p.pixCopyPaste;
    p.failureReason = u.failureReason ?? p.failureReason;
    return { ...p };
  }
  async annotate(id: string, u: StatusUpdate) {
    const p = this.payments.get(id);
    if (!p) return null;
    p.failureReason = u.failureReason ?? p.failureReason;
    return { ...p };
  }
  async addEvent(paymentId: string, type: string, fromStatus: PaymentStatus | null, toStatus: PaymentStatus | null, payload?: unknown) {
    this.events.push({ id: randomUUID(), paymentId, type, fromStatus, toStatus, payload: payload ?? null, createdAt: new Date() });
  }
  async listEvents(paymentId: string) {
    return this.events.filter((e) => e.paymentId === paymentId);
  }
}

export class FakeGateway implements PaymentGateway {
  createCalls: CreateGatewayPaymentInput[] = [];
  nextCreate: "ok" | "rejected" | "unavailable" = "ok";
  remoteStatus: string | null = "PROCESSING"; // null => transação desconhecida
  queryUnavailable = false;

  async createPayment(input: CreateGatewayPaymentInput): Promise<GatewayPaymentResult> {
    this.createCalls.push(input);
    if (this.nextCreate === "rejected") throw new GatewayRejectedError("out_trade_no is duplicate", "duplicate-out_trade_no");
    if (this.nextCreate === "unavailable") throw new GatewayUnavailableError("timeout");
    return { tradeNo: "T-" + input.outTradeNo.slice(0, 8), payUrl: "https://checkout.test/pay", pixCopyPaste: "00020126fake-br-code", tradeStatus: "PROCESSING" };
  }
  async queryPayment(): Promise<GatewayQueryResult | null> {
    if (this.queryUnavailable) throw new GatewayUnavailableError("timeout");
    return this.remoteStatus === null ? null : { tradeNo: "T-1", tradeStatus: this.remoteStatus };
  }
}
