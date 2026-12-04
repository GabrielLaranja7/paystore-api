import { describe, expect, it } from "vitest";
import { API_KEY, buildTestApp, validBody } from "./helpers";

const auth = { "x-api-key": API_KEY };

describe("POST /payments", () => {
  it("cria o pagamento, chama o gateway e devolve 201 com payUrl (sem expor o documento)", async () => {
    const { http, gateway } = buildTestApp();
    const res = await http.post("/payments").set(auth).send(validBody);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: "PROCESSING",
      amount: 12.5,
      currency: "BRL",
      payUrl: "https://checkout.test/pay",
      pixCopyPaste: "00020126fake-br-code",
      customer: { name: "Maria Silva", document: { type: "CPF", number: "*********82" } },
    });
    expect(gateway.createCalls).toHaveLength(1);
    expect(gateway.createCalls[0]).toMatchObject({
      amount: "12.50",
      outTradeNo: res.body.id,
      customer: { name: "Maria Silva" },
    });
    expect(gateway.createCalls[0].notifyUrl).toContain("/webhooks/pagsmile?token=");
    expect(JSON.stringify(res.body)).not.toContain("11032341882");
  });

  it("exige o nome do cliente, pois a Pagsmile o exige (400)", async () => {
    const { http, gateway } = buildTestApp();
    const res = await http
      .post("/payments")
      .set(auth)
      .send({ ...validBody, customer: { document: validBody.customer.document } });

    expect(res.status).toBe(400);
    expect(gateway.createCalls).toHaveLength(0);
  });

  it("exige x-api-key (401)", async () => {
    const { http } = buildTestApp();
    expect((await http.post("/payments").send(validBody)).status).toBe(401);
    expect((await http.post("/payments").set("x-api-key", "errada-errada-errada").send(validBody)).status).toBe(401);
  });

  it.each([
    ["valor negativo", { ...validBody, amount: -5 }],
    ["valor abaixo do mínimo", { ...validBody, amount: 0.05 }],
    ["valor acima do máximo", { ...validBody, amount: 50001 }],
    ["mais de 2 casas decimais", { ...validBody, amount: 10.123 }],
    ["valor como texto", { ...validBody, amount: "10" }],
    ["CPF inválido", { ...validBody, customer: { document: { type: "CPF", number: "11111111111" } } }],
    ["campo extra", { ...validBody, hacker: true }],
    ["descrição vazia", { ...validBody, description: "" }],
  ])("rejeita %s com 400 e não chama o gateway", async (_n, body) => {
    const { http, gateway } = buildTestApp();
    const res = await http.post("/payments").set(auth).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(gateway.createCalls).toHaveLength(0);
  });

  it("rejeita JSON malformado com 400", async () => {
    const { http } = buildTestApp();
    const res = await http.post("/payments").set(auth).set("content-type", "application/json").send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("Idempotency-Key repetida devolve o mesmo pagamento (200) sem nova cobrança", async () => {
    const { http, gateway } = buildTestApp();
    const k = { ...auth, "idempotency-key": "pedido-1001-a" };
    const first = await http.post("/payments").set(k).send(validBody);
    const second = await http.post("/payments").set(k).send(validBody);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("Idempotency-Key inválida retorna 400", async () => {
    const { http } = buildTestApp();
    const res = await http.post("/payments").set({ ...auth, "idempotency-key": "curta" }).send(validBody);
    expect(res.status).toBe(400);
  });

  it("gateway recusa: 422, pagamento fica FAILED e consultável", async () => {
    const { http, gateway } = buildTestApp();
    gateway.nextCreate = "rejected";
    const res = await http.post("/payments").set(auth).send(validBody);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("PAYMENT_REJECTED");

    const saved = await http.get(`/payments/${res.body.error.details.paymentId}`).set(auth);
    expect(saved.body.status).toBe("FAILED");
    expect(saved.body.failureReason).toContain("duplicate");
  });

  it("gateway indisponível: 502 e pagamento permanece PENDING (resultado desconhecido)", async () => {
    const { http, gateway } = buildTestApp();
    gateway.nextCreate = "unavailable";
    const res = await http.post("/payments").set(auth).send(validBody);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("GATEWAY_UNAVAILABLE");

    const saved = await http.get(`/payments/${res.body.error.details.paymentId}`).set(auth);
    expect(saved.body.status).toBe("PENDING");
  });

  it("após 502, /sync reconcilia com o gateway", async () => {
    const { http, gateway } = buildTestApp();
    gateway.nextCreate = "unavailable";
    const failed = await http.post("/payments").set(auth).send(validBody);
    const id = failed.body.error.details.paymentId;

    gateway.remoteStatus = "SUCCESS";
    const synced = await http.post(`/payments/${id}/sync`).set(auth);
    expect(synced.status).toBe(200);
    expect(synced.body.status).toBe("APPROVED");
  });
});

describe("GET /payments", () => {
  it("consulta por id, 404 inexistente e 400 para id inválido", async () => {
    const { http } = buildTestApp();
    const created = await http.post("/payments").set(auth).send(validBody);
    expect((await http.get(`/payments/${created.body.id}`).set(auth)).status).toBe(200);
    expect((await http.get("/payments/3f1c2a4e-8d5b-4c7a-9a1e-2b6d7f8a9c10").set(auth)).status).toBe(404);
    expect((await http.get("/payments/abc").set(auth)).status).toBe(400);
  });

  it("lista com filtros e paginação", async () => {
    const { http, gateway } = buildTestApp();
    await http.post("/payments").set(auth).send(validBody);
    await http.post("/payments").set(auth).send({ ...validBody, buyerId: "outro" });
    gateway.nextCreate = "rejected";
    await http.post("/payments").set(auth).send(validBody);

    const all = await http.get("/payments?limit=2&page=1").set(auth);
    expect(all.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(all.body.data).toHaveLength(2);

    expect((await http.get("/payments?status=FAILED").set(auth)).body.pagination.total).toBe(1);
    expect((await http.get("/payments?buyerId=outro").set(auth)).body.pagination.total).toBe(1);
    expect((await http.get("/payments?status=INVALIDO").set(auth)).status).toBe(400);
    expect((await http.get("/payments?limit=1000").set(auth)).status).toBe(400);
  });

  it("histórico de eventos", async () => {
    const { http } = buildTestApp();
    const created = await http.post("/payments").set(auth).send(validBody);
    const res = await http.get(`/payments/${created.body.id}/events`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: { type: string }) => e.type)).toEqual(["CREATED", "GATEWAY_SUBMITTED", "STATUS_SYNC"]);
  });
});

describe("infra", () => {
  it("rota inexistente retorna 404 no formato padrão; /health e /docs.json são públicos", async () => {
    const { http } = buildTestApp();
    expect((await http.get("/nada")).body.error.code).toBe("NOT_FOUND");
    expect((await http.get("/health")).body).toEqual({ status: "ok" });
    const spec = await http.get("/docs.json");
    expect(spec.body.openapi).toBe("3.0.3");
    expect(Object.keys(spec.body.paths)).toContain("/payments/{id}");
    expect((await http.get("/docs/")).status).toBe(200);
  });
});
