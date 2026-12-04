import type { DocumentType } from "../payment.types";

export interface CreateGatewayPaymentInput {
  outTradeNo: string; // ID do nosso pagamento (único no gateway)
  amount: string; // "12.01"
  subject: string;
  buyerId: string;
  customer: { name: string; documentType: DocumentType; documentNumber: string };
  notifyUrl: string;
}

export interface GatewayPaymentResult {
  tradeNo: string;
  payUrl: string | null;
  pixCopyPaste: string | null; // BR Code (campo qr_code da Pagsmile)
  tradeStatus: string;
}

export interface GatewayQueryResult {
  tradeNo: string | null;
  tradeStatus: string;
}

// Contrato do gateway. A regra de negócio só conhece esta interface;
// trocar de provedor (ou usar um fake nos testes) não afeta o resto do código.
export interface PaymentGateway {
  createPayment(input: CreateGatewayPaymentInput): Promise<GatewayPaymentResult>;
  /** Retorna null se o gateway não conhece a transação. */
  queryPayment(outTradeNo: string): Promise<GatewayQueryResult | null>;
}
