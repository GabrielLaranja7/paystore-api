// Especificação OpenAPI 3.0 servida em /docs (Swagger UI) e /docs.json.
const errorResponse = (description: string, code: string, message: string, details?: unknown) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/Error" },
      example: { error: { code, message, ...(details ? { details } : {}) } },
    },
  },
});

const paymentExample = {
  id: "3f1c2a4e-8d5b-4c7a-9a1e-2b6d7f8a9c10",
  status: "PROCESSING",
  amount: 12.5,
  currency: "BRL",
  description: "Pedido #1001 - Camiseta preta",
  buyerId: "cliente-42",
  customer: { name: "Maria Silva", document: { type: "CPF", number: "*********82" } },
  payUrl: "https://checkout.pagsmile.com/exemplo",
  pixCopyPaste: "00020126580014br.gov.bcb.pix0136exemplo5204000053039865406012.505802BR5908PAGSMILE6008Sao Paulo6304ABCD",
  gatewayTradeNo: "2026120310293900083",
  failureReason: null,
  createdAt: "2026-12-03T14:05:01.000Z",
  updatedAt: "2026-12-03T14:05:02.000Z",
};

const idParam = {
  name: "id",
  in: "path",
  required: true,
  description: "UUID do pagamento",
  schema: { type: "string", format: "uuid" },
  example: paymentExample.id,
};

const secured = [{ ApiKeyAuth: [] }];
const unauthorized = errorResponse("x-api-key ausente ou inválida", "UNAUTHORIZED", "x-api-key inválida");
const notFound = errorResponse("Pagamento não encontrado", "NOT_FOUND", "Pagamento não encontrado");
const badId = errorResponse("Parâmetro inválido", "VALIDATION_ERROR", "Dados inválidos", [
  { field: "id", message: "id deve ser um UUID" },
]);
const gatewayDown = errorResponse(
  "Gateway indisponível; o resultado é desconhecido",
  "GATEWAY_UNAVAILABLE",
  "Não foi possível confirmar o pagamento com o gateway. Consulte POST /payments/{id}/sync mais tarde.",
  { paymentId: paymentExample.id },
);

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "PayStore API",
    version: "1.0.0",
    description:
      "API de pagamentos via Pix integrada ao **sandbox da Pagsmile**.\n\n" +
      "**Como testar:** clique em **Authorize**, informe a `x-api-key` configurada no `.env` e use *Try it out*.\n\n" +
      "**Ciclo de vida do pagamento:** `PENDING` → `PROCESSING` → `APPROVED` | `FAILED` | `CANCELLED`. " +
      "Estados finais nunca mudam. Após criar, abra a `payUrl` para concluir o pagamento no sandbox; " +
      "o status é atualizado por webhook ou por `POST /payments/{id}/sync`.",
  },
  servers: [{ url: "/", description: "Servidor atual" }],
  tags: [
    { name: "Payments", description: "Criação e consulta de pagamentos" },
    { name: "Webhooks", description: "Notificações da Pagsmile" },
    { name: "Health", description: "Disponibilidade da API" },
  ],
  paths: {
    "/payments": {
      post: {
        tags: ["Payments"],
        summary: "Criar pagamento",
        description:
          "Valida os dados, salva o pagamento e cria a cobrança na Pagsmile. Retorna a `payUrl` e o código Pix copia e cola (`pixCopyPaste`) para o cliente pagar. " +
          "Envie o header `Idempotency-Key` para tornar a chamada segura contra repetições: a mesma chave devolve o pagamento já criado (HTTP 200).",
        security: secured,
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description: "Chave única da operação (8-128 caracteres: letras, números, _ - : .)",
            schema: { type: "string" },
            example: "pedido-1001-tentativa-1",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreatePaymentRequest" },
              examples: {
                cpf: {
                  summary: "Cliente pessoa física",
                  value: {
                    amount: 12.5,
                    description: "Pedido #1001 - Camiseta preta",
                    buyerId: "cliente-42",
                    customer: { name: "Maria Silva", document: { type: "CPF", number: "11032341882" } },
                  },
                },
              },
            },
          },
        },
        responses: {
          "201": {
            description: "Pagamento criado",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/Payment" }, example: paymentExample },
            },
          },
          "200": {
            description: "Idempotency-Key já utilizada: retorna o pagamento existente",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Payment" }, example: paymentExample } },
          },
          "400": errorResponse("Dados inválidos", "VALIDATION_ERROR", "Dados inválidos", [
            { field: "customer.document.number", message: "CPF inválido" },
          ]),
          "401": unauthorized,
          "422": errorResponse(
            "Gateway recusou o pagamento (status FAILED)",
            "PAYMENT_REJECTED",
            "Pagamento recusado pelo gateway: out_trade_no is duplicate",
            { paymentId: paymentExample.id },
          ),
          "429": errorResponse("Muitas requisições", "RATE_LIMITED", "Muitas requisições, tente novamente em instantes"),
          "502": gatewayDown,
        },
      },
      get: {
        tags: ["Payments"],
        summary: "Listar pagamentos (histórico com filtros)",
        security: secured,
        parameters: [
          { name: "status", in: "query", schema: { $ref: "#/components/schemas/PaymentStatus" } },
          { name: "buyerId", in: "query", schema: { type: "string" }, example: "cliente-42" },
          { name: "from", in: "query", description: "Criado a partir de (ISO 8601)", schema: { type: "string", format: "date-time" } },
          { name: "to", in: "query", description: "Criado até (ISO 8601)", schema: { type: "string", format: "date-time" } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          "200": {
            description: "Lista paginada, do mais recente para o mais antigo",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PaymentList" },
                example: { data: [paymentExample], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
              },
            },
          },
          "400": errorResponse("Filtro inválido", "VALIDATION_ERROR", "Dados inválidos", [
            { field: "limit", message: "Number must be less than or equal to 100" },
          ]),
          "401": unauthorized,
        },
      },
    },
    "/payments/{id}": {
      get: {
        tags: ["Payments"],
        summary: "Consultar pagamento",
        security: secured,
        parameters: [idParam],
        responses: {
          "200": {
            description: "Pagamento encontrado",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Payment" }, example: paymentExample } },
          },
          "400": badId,
          "401": unauthorized,
          "404": notFound,
        },
      },
    },
    "/payments/{id}/events": {
      get: {
        tags: ["Payments"],
        summary: "Histórico de eventos do pagamento",
        description: "Auditoria: criação, envio ao gateway, erros, webhooks recebidos e mudanças de status.",
        security: secured,
        parameters: [idParam],
        responses: {
          "200": {
            description: "Eventos em ordem cronológica",
            content: {
              "application/json": {
                schema: { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/PaymentEvent" } } } },
                example: {
                  data: [
                    { id: "a1", type: "CREATED", fromStatus: null, toStatus: "PENDING", createdAt: "2026-12-03T14:05:01.000Z" },
                    { id: "a2", type: "STATUS_SYNC", fromStatus: "PENDING", toStatus: "PROCESSING", createdAt: "2026-12-03T14:05:02.000Z" },
                  ],
                },
              },
            },
          },
          "400": badId,
          "401": unauthorized,
          "404": notFound,
        },
      },
    },
    "/payments/{id}/sync": {
      post: {
        tags: ["Payments"],
        summary: "Sincronizar status com o gateway",
        description:
          "Consulta a Pagsmile (`/trade/query`) e atualiza o status local. Use quando um webhook não chegou " +
          "ou quando a criação retornou 502 (resultado desconhecido). Estados finais não são alterados.",
        security: secured,
        parameters: [idParam],
        responses: {
          "200": {
            description: "Pagamento com o status atualizado",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Payment" }, example: { ...paymentExample, status: "APPROVED" } } },
          },
          "400": badId,
          "401": unauthorized,
          "404": notFound,
          "502": gatewayDown,
        },
      },
    },
    "/webhooks/pagsmile": {
      post: {
        tags: ["Webhooks"],
        summary: "Notificação (IPN) da Pagsmile",
        description:
          "Chamado pela Pagsmile no `notify_url`. Protegido pelo `token` na query string. " +
          "O payload **não é confiado**: a API usa só o `out_trade_no` e consulta o status real no gateway. " +
          "É idempotente: notificações repetidas ou atrasadas não alteram estados finais. Responde `success` em texto puro.",
        parameters: [{ name: "token", in: "query", required: true, schema: { type: "string" }, description: "WEBHOOK_TOKEN configurado no .env" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", additionalProperties: true },
              example: { out_trade_no: paymentExample.id, trade_no: "2026120310293900083", trade_status: "SUCCESS", amount: "12.50", currency: "BRL" },
            },
          },
        },
        responses: {
          "200": { description: "Processada", content: { "text/plain": { schema: { type: "string" }, example: "success" } } },
          "401": errorResponse("Token inválido", "UNAUTHORIZED", "Token de webhook inválido"),
          "500": { description: "Falha temporária; a Pagsmile tentará reenviar", content: { "text/plain": { schema: { type: "string" }, example: "error" } } },
        },
      },
    },
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Verificar disponibilidade (API e banco)",
        responses: {
          "200": { description: "OK", content: { "application/json": { example: { status: "ok" } } } },
          "503": { description: "Banco indisponível", content: { "application/json": { example: { status: "unavailable" } } } },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      ApiKeyAuth: { type: "apiKey", in: "header", name: "x-api-key", description: "Valor de API_KEY do .env" },
    },
    schemas: {
      PaymentStatus: {
        type: "string",
        enum: ["PENDING", "PROCESSING", "APPROVED", "FAILED", "CANCELLED"],
        description:
          "PENDING: salvo, ainda sem confirmação do gateway. PROCESSING: aguardando o cliente pagar. APPROVED/FAILED/CANCELLED: estados finais.",
      },
      CreatePaymentRequest: {
        type: "object",
        required: ["amount", "description", "buyerId", "customer"],
        additionalProperties: false,
        properties: {
          amount: { type: "number", minimum: 0.1, maximum: 50000, multipleOf: 0.01, description: "Valor em reais", example: 12.5 },
          description: { type: "string", minLength: 1, maxLength: 128, example: "Pedido #1001 - Camiseta preta" },
          buyerId: { type: "string", minLength: 1, maxLength: 64, description: "ID do comprador no seu sistema", example: "cliente-42" },
          customer: {
            type: "object",
            required: ["name", "document"],
            properties: {
              name: { type: "string", minLength: 1, maxLength: 120, description: "Obrigatório na Pagsmile", example: "Maria Silva" },
              document: {
                type: "object",
                required: ["type", "number"],
                properties: {
                  type: { type: "string", enum: ["CPF", "CNPJ"] },
                  number: { type: "string", description: "CPF (11 dígitos) ou CNPJ (14), com ou sem pontuação; os dígitos verificadores são validados", example: "11032341882" },
                },
              },
            },
          },
        },
      },
      Payment: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          status: { $ref: "#/components/schemas/PaymentStatus" },
          amount: { type: "number" },
          currency: { type: "string", example: "BRL" },
          description: { type: "string" },
          buyerId: { type: "string" },
          customer: {
            type: "object",
            properties: {
              name: { type: "string" },
              document: { type: "object", properties: { type: { type: "string" }, number: { type: "string", description: "Mascarado" } } },
            },
          },
          payUrl: { type: "string", nullable: true, description: "URL de checkout para o cliente pagar" },
          pixCopyPaste: { type: "string", nullable: true, description: "Código Pix copia e cola (BR Code) para pagar no app do banco" },
          gatewayTradeNo: { type: "string", nullable: true },
          failureReason: { type: "string", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      PaymentList: {
        type: "object",
        properties: {
          data: { type: "array", items: { $ref: "#/components/schemas/Payment" } },
          pagination: {
            type: "object",
            properties: {
              page: { type: "integer" },
              limit: { type: "integer" },
              total: { type: "integer" },
              totalPages: { type: "integer" },
            },
          },
        },
      },
      PaymentEvent: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string", example: "STATUS_SYNC" },
          fromStatus: { type: "string", nullable: true },
          toStatus: { type: "string", nullable: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "VALIDATION_ERROR" },
              message: { type: "string" },
              details: { description: "Informações adicionais (opcional)" },
            },
          },
        },
      },
    },
  },
} as const;
