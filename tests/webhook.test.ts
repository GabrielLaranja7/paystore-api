import { describe, expect, it } from "vitest";
import { API_KEY, WEBHOOK_TOKEN, buildTestApp, validBody } from "./helpers";

const auth = { "x-api-key": API_KEY };
const url = `/webhooks/pagsmile?token=${WEBHOOK_TOKEN}`;

async function createPayment(ctx: ReturnType<typeof buildTestApp>) {
  const res = await ctx.http.post("/payments").set(auth).send(validBody);
  return res.body.id as string;
}

describe("POST /webhooks/pagsmile", () => {
  it("rejeita token ausente ou errado (401)", async () => {
    const ctx = buildTestApp();
    expect((await ctx.http.post("/webhooks/pagsmile").send({})).status).toBe(401);
    expect((await ctx.http.post("/webhooks/pagsmile?token=errado").send({})).status).toBe(401);
  });

  it("aprova o pagamento após confirmar o status real no gateway e responde 'success'", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.remoteStatus = "SUCCESS";

    const res = await ctx.http.post(url).send({ out_trade_no: id, trade_no: "T", trade_status: "SUCCESS" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("success");
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("APPROVED");
  });

  it("NÃO confia no payload: webhook diz SUCCESS mas o gateway diz PROCESSING", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.remoteStatus = "PROCESSING";

    await ctx.http.post(url).send({ out_trade_no: id, trade_status: "SUCCESS" });
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("PROCESSING");
  });

  it("é idempotente: webhook repetido não duplica eventos de mudança", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.remoteStatus = "SUCCESS";

    for (let i = 0; i < 3; i++) {
      expect((await ctx.http.post(url).send({ out_trade_no: id })).text).toBe("success");
    }
    const events = (await ctx.http.get(`/payments/${id}/events`).set(auth)).body.data;
    expect(events.filter((e: { type: string }) => e.type === "WEBHOOK_VERIFIED")).toHaveLength(1);
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("APPROVED");
  });

  it("estado final não retrocede (webhook atrasado dizendo PROCESSING)", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.remoteStatus = "SUCCESS";
    await ctx.http.post(url).send({ out_trade_no: id });

    ctx.gateway.remoteStatus = "PROCESSING";
    await ctx.http.post(url).send({ out_trade_no: id });
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("APPROVED");
  });

  it("pagamento desconhecido ou payload inválido: responde success sem erro", async () => {
    const ctx = buildTestApp();
    expect((await ctx.http.post(url).send({ out_trade_no: "3f1c2a4e-8d5b-4c7a-9a1e-2b6d7f8a9c10" })).text).toBe("success");
    expect((await ctx.http.post(url).send({ qualquer: "coisa" })).text).toBe("success");
  });

  it("gateway fora ao verificar: 500 para a Pagsmile reenviar depois", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.queryUnavailable = true;
    const res = await ctx.http.post(url).send({ out_trade_no: id });
    expect(res.status).toBe(500);
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("PROCESSING");
  });

  it("gateway reporta falha: pagamento vira FAILED", async () => {
    const ctx = buildTestApp();
    const id = await createPayment(ctx);
    ctx.gateway.remoteStatus = "FAILED";
    await ctx.http.post(url).send({ out_trade_no: id });
    expect((await ctx.http.get(`/payments/${id}`).set(auth)).body.status).toBe("FAILED");
  });
});
