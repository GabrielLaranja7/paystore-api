import { maskDocument } from "../../lib/document";
import type { Payment, PaymentEvent } from "./payment.types";

// Contrato público da API: nunca expõe o documento completo nem campos internos.
export function presentPayment(p: Payment) {
  return {
    id: p.id,
    status: p.status,
    amount: p.amountCents / 100,
    currency: p.currency,
    description: p.description,
    buyerId: p.buyerId,
    customer: {
      name: p.customerName,
      document: { type: p.documentType, number: maskDocument(p.documentNumber) },
    },
    payUrl: p.payUrl,
    pixCopyPaste: p.pixCopyPaste,
    gatewayTradeNo: p.gatewayTradeNo,
    failureReason: p.failureReason,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function presentEvent(e: PaymentEvent) {
  return {
    id: e.id,
    type: e.type,
    fromStatus: e.fromStatus,
    toStatus: e.toStatus,
    createdAt: e.createdAt.toISOString(),
  };
}
