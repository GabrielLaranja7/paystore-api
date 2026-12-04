export const PAYMENT_STATUSES = ["PENDING", "PROCESSING", "APPROVED", "FAILED", "CANCELLED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type DocumentType = "CPF" | "CNPJ";

export interface Payment {
  id: string;
  amountCents: number;
  currency: string;
  description: string;
  buyerId: string;
  customerName: string;
  documentType: DocumentType;
  documentNumber: string;
  status: PaymentStatus;
  gatewayTradeNo: string | null;
  payUrl: string | null;
  pixCopyPaste: string | null;
  failureReason: string | null;
  idempotencyKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentEvent {
  id: string;
  paymentId: string;
  type: string;
  fromStatus: PaymentStatus | null;
  toStatus: PaymentStatus | null;
  payload: unknown;
  createdAt: Date;
}

export interface NewPayment {
  amountCents: number;
  description: string;
  buyerId: string;
  customerName: string;
  documentType: DocumentType;
  documentNumber: string;
  idempotencyKey: string | null;
}

export interface ListFilters {
  status?: PaymentStatus;
  buyerId?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

// Máquina de estados: o que pode virar o quê.
// APPROVED, FAILED e CANCELLED são finais (um webhook repetido ou atrasado não os altera).
export const ALLOWED_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  PENDING: ["PROCESSING", "APPROVED", "FAILED", "CANCELLED"],
  PROCESSING: ["APPROVED", "FAILED", "CANCELLED"],
  APPROVED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
