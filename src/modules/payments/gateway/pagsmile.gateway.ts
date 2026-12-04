import { GatewayRejectedError, GatewayUnavailableError } from "../../../lib/errors";
import type {
  CreateGatewayPaymentInput,
  GatewayPaymentResult,
  GatewayQueryResult,
  PaymentGateway,
} from "./payment.gateway";
import type { PaymentStatus } from "../payment.types";

export interface PagsmileConfig {
  baseUrl: string;
  appId: string;
  securityKey: string;
  method: string;
  timeoutMs: number;
}

interface PagsmileResponse {
  code?: string;
  msg?: string;
  sub_code?: string;
  sub_msg?: string;
  trade_no?: string;
  trade_status?: string;
  pay_url?: string;
  qr_code?: string;
}

// Timestamp no formato exigido pela Pagsmile: yyyy-MM-dd HH:mm:ss (horário de Brasília).
export function pagsmileTimestamp(date = new Date()): string {
  return date.toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

// Converte o status da Pagsmile para o status interno.
// SUCCESS/PROCESSING/AUTHORIZED aparecem na documentação; os demais são tratados de
// forma defensiva. Status desconhecido retorna null e é ignorado (nunca "chutamos").
export function mapPagsmileStatus(status: string): PaymentStatus | null {
  switch (status.toUpperCase()) {
    case "SUCCESS":
      return "APPROVED";
    case "PROCESSING":
    case "AUTHORIZED":
      return "PROCESSING";
    case "FAILED":
    case "FAIL":
      return "FAILED";
    case "CLOSED":
    case "CANCELLED":
    case "CANCELED":
    case "EXPIRED":
      return "CANCELLED";
    default:
      return null;
  }
}

export class PagsmileGateway implements PaymentGateway {
  private readonly authorization: string;

  constructor(
    private readonly cfg: PagsmileConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    // Authorization: Basic base64(app_id:security_key)
    this.authorization = `Basic ${Buffer.from(`${cfg.appId}:${cfg.securityKey}`).toString("base64")}`;
  }

  async createPayment(input: CreateGatewayPaymentInput): Promise<GatewayPaymentResult> {
    const body = {
      app_id: this.cfg.appId,
      method: this.cfg.method,
      out_trade_no: input.outTradeNo,
      notify_url: input.notifyUrl,
      timestamp: pagsmileTimestamp(),
      subject: input.subject.slice(0, 128),
      order_amount: input.amount,
      order_currency: "BRL",
      buyer_id: input.buyerId,
      customer: {
        name: input.customer.name,
        identify: { type: input.customer.documentType, number: input.customer.documentNumber },
      },
    };
    const res = await this.post("/trade/pay", body);
    if (!res.trade_no) throw new GatewayUnavailableError("Resposta da Pagsmile sem trade_no");
    return {
      tradeNo: res.trade_no,
      payUrl: res.pay_url || null,
      pixCopyPaste: res.qr_code || null,
      tradeStatus: res.trade_status ?? "PROCESSING",
    };
  }

  async queryPayment(outTradeNo: string): Promise<GatewayQueryResult | null> {
    try {
      const res = await this.post("/trade/query", {
        app_id: this.cfg.appId,
        timestamp: pagsmileTimestamp(),
        out_trade_no: outTradeNo,
      });
      return { tradeNo: res.trade_no ?? null, tradeStatus: res.trade_status ?? "" };
    } catch (err) {
      // Transação inexistente no gateway não é "erro de infraestrutura".
      if (err instanceof GatewayRejectedError) return null;
      throw err;
    }
  }

  private async post(path: string, body: unknown): Promise<PagsmileResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.cfg.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          Authorization: this.authorization,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.cfg.timeoutMs),
      });
    } catch (err) {
      throw new GatewayUnavailableError(`Falha de comunicação com a Pagsmile: ${(err as Error).message}`);
    }

    if (response.status >= 500) {
      throw new GatewayUnavailableError(`Pagsmile indisponível (HTTP ${response.status})`);
    }

    let data: PagsmileResponse;
    try {
      data = (await response.json()) as PagsmileResponse;
    } catch {
      throw new GatewayUnavailableError(`Resposta ilegível da Pagsmile (HTTP ${response.status})`);
    }

    // code "10000" = sucesso. Qualquer outro código é uma recusa de negócio.
    if (data.code !== "10000") {
      throw new GatewayRejectedError(
        data.sub_msg || data.msg || `Pagsmile recusou a operação (HTTP ${response.status})`,
        data.sub_code,
      );
    }
    return data;
  }
}
