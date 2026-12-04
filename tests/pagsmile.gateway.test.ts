import { describe, expect, it, vi } from "vitest";
import { GatewayRejectedError, GatewayUnavailableError } from "../src/lib/errors";
import { PagsmileGateway, mapPagsmileStatus, pagsmileTimestamp } from "../src/modules/payments/gateway/pagsmile.gateway";

const cfg = { baseUrl: "https://gw.test", appId: "APP", securityKey: "KEY", method: "PIX", timeoutMs: 1000 };
const input = {
  outTradeNo: "id-1",
  amount: "12.50",
  subject: "Pedido",
  buyerId: "b1",
  customer: { name: "Maria Silva", documentType: "CPF" as const, documentNumber: "11032341882" },
  notifyUrl: "http://x/webhooks/pagsmile?token=t",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("PagsmileGateway", () => {
  it("envia o contrato correto e autentica com Basic app_id:security_key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json({ code: "10000", msg: "Success", trade_no: "T1", trade_status: "PROCESSING", pay_url: "https://checkout", qr_code: "00020126br-code" }),
    );
    const gw = new PagsmileGateway(cfg, fetchMock as unknown as typeof fetch);
    const res = await gw.createPayment(input);

    expect(res).toEqual({
      tradeNo: "T1",
      payUrl: "https://checkout",
      pixCopyPaste: "00020126br-code",
      tradeStatus: "PROCESSING",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://gw.test/trade/pay");
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("APP:KEY").toString("base64")}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      app_id: "APP",
      method: "PIX",
      out_trade_no: "id-1",
      order_amount: "12.50",
      order_currency: "BRL",
      buyer_id: "b1",
      customer: { name: "Maria Silva", identify: { type: "CPF", number: "11032341882" } },
    });
    expect(body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it("recusa de negócio (out_trade_no duplicado) vira GatewayRejectedError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json({ code: "40002", msg: "Business Failed", sub_code: "duplicate-out_trade_no", sub_msg: "out_trade_no is duplicate" }, 400),
    );
    const gw = new PagsmileGateway(cfg, fetchMock as unknown as typeof fetch);
    await expect(gw.createPayment(input)).rejects.toMatchObject({
      name: "GatewayRejectedError",
      subCode: "duplicate-out_trade_no",
    });
  });

  it.each([
    ["erro de rede", () => Promise.reject(new Error("ECONNRESET"))],
    ["HTTP 503", () => Promise.resolve(new Response("down", { status: 503 }))],
    ["resposta que não é JSON", () => Promise.resolve(new Response("<html>", { status: 200 }))],
  ])("%s vira GatewayUnavailableError", async (_name, impl) => {
    const gw = new PagsmileGateway(cfg, vi.fn().mockImplementation(impl) as unknown as typeof fetch);
    await expect(gw.createPayment(input)).rejects.toBeInstanceOf(GatewayUnavailableError);
  });

  it("queryPayment retorna null quando o gateway não conhece a transação", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ code: "40004", msg: "Business Failed", sub_msg: "not found" }, 400));
    const gw = new PagsmileGateway(cfg, fetchMock as unknown as typeof fetch);
    await expect(gw.queryPayment("x")).resolves.toBeNull();
  });

  it("queryPayment propaga indisponibilidade", async () => {
    const gw = new PagsmileGateway(cfg, vi.fn().mockRejectedValue(new Error("boom")) as unknown as typeof fetch);
    await expect(gw.queryPayment("x")).rejects.toBeInstanceOf(GatewayUnavailableError);
  });

  it("mapeia status do gateway e ignora os desconhecidos", () => {
    expect(mapPagsmileStatus("SUCCESS")).toBe("APPROVED");
    expect(mapPagsmileStatus("PROCESSING")).toBe("PROCESSING");
    expect(mapPagsmileStatus("failed")).toBe("FAILED");
    expect(mapPagsmileStatus("EXPIRED")).toBe("CANCELLED");
    expect(mapPagsmileStatus("ALGO_NOVO")).toBeNull();
  });

  it("gera timestamp no formato yyyy-MM-dd HH:mm:ss", () => {
    expect(pagsmileTimestamp(new Date("2026-12-03T17:05:01Z"))).toBe("2026-12-03 14:05:01");
  });

  it("GatewayRejectedError é distinto de GatewayUnavailableError", () => {
    expect(new GatewayRejectedError("x")).not.toBeInstanceOf(GatewayUnavailableError);
  });
});
