import request from "supertest";
import { createApp } from "../src/app";
import { PaymentService } from "../src/modules/payments/payment.service";
import { FakeGateway, InMemoryRepo } from "./fakes";

export const API_KEY = "test-api-key-123456";
export const WEBHOOK_TOKEN = "test-webhook-token-123456";

export function buildTestApp() {
  const repo = new InMemoryRepo();
  const gateway = new FakeGateway();
  const service = new PaymentService(repo, gateway, {
    publicBaseUrl: "http://localhost:3000",
    webhookToken: WEBHOOK_TOKEN,
  });
  const app = createApp({ paymentService: service, apiKey: API_KEY, checkDatabase: async () => {} });
  return { app, repo, gateway, http: request(app) };
}

export const validBody = {
  amount: 12.5,
  description: "Pedido #1001",
  buyerId: "cliente-42",
  customer: { name: "Maria Silva", document: { type: "CPF", number: "110.323.418-82" } },
};
