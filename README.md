# PayStore API

API REST de pagamentos via **Pix**, integrada ao **sandbox da Pagsmile**. Permite criar e consultar transações, mantém o estado de cada pagamento no PostgreSQL e recebe webhooks de confirmação.

Projeto desenvolvido para o desafio técnico de **Desenvolvedor Back-end Júnior**.

## Tecnologias

| Tecnologia                  | Uso                                                     |
| --------------------------- | ------------------------------------------------------- |
| Node.js 22 + TypeScript     | Runtime e tipagem                                       |
| Express 4                   | API HTTP                                                |
| PostgreSQL 16 + `pg`        | Persistência (SQL puro, migrations em `/migrations`)    |
| Zod                         | Validação de entrada e de variáveis de ambiente         |
| Swagger UI (OpenAPI 3)      | Documentação interativa em `/docs`                      |
| Pino                        | Logs estruturados (JSON) com redação de dados sensíveis |
| Helmet + express-rate-limit | Cabeçalhos de segurança e limite de requisições         |
| Vitest + Supertest          | Testes automatizados                                    |
| Docker + Docker Compose     | Execução padronizada                                    |

## Arquitetura

```
src/
├── config/env.ts            # lê e valida variáveis de ambiente (falha cedo se faltar algo)
├── db/                      # pool do Postgres e runner de migrations
├── lib/                     # erros, logger, validação de CPF/CNPJ
├── middlewares/             # autenticação, validação, tratamento de erros
├── docs/openapi.ts          # especificação OpenAPI
├── modules/payments/
│   ├── payment.routes.ts    # camada HTTP (só traduz HTTP <-> service)
│   ├── payment.service.ts   # regras de negócio e máquina de estados
│   ├── payment.repository.ts# acesso ao banco (interface + implementação Postgres)
│   ├── payment.schemas.ts   # contratos de entrada (Zod)
│   ├── webhook.routes.ts    # recebe notificações da Pagsmile
│   └── gateway/             # interface PaymentGateway + implementação Pagsmile
├── app.ts                   # monta o Express recebendo as dependências
└── server.ts                # composição final (único lugar que lê o ambiente)
```

Cada camada tem uma responsabilidade: **routes** cuidam de HTTP, **service** das regras, **repository** do banco e **gateway** da comunicação externa. O service depende de _interfaces_ (`PaymentRepository`, `PaymentGateway`), por isso os testes usam versões em memória, sem banco nem rede.

## Integração escolhida: Pagsmile (sandbox)

Endpoints usados (base `https://gateway-test.pagsmile.com`), autenticados com `Authorization: Basic base64(app_id:security_key)`:

- `POST /trade/pay`: cria a cobrança Pix (`method: "PIX"`; envia `customer.name` e `customer.identify`, conforme a [documentação de payin Pix](https://docs.pagsmile.com/reference/payin/submit-a-payin/brazil/pix)). A resposta traz `pay_url` e `qr_code` (copia e cola).
- `POST /trade/query`: consulta o status real de uma transação.

### Fluxo de pagamento

```
Cliente ──POST /payments──▶ API ──valida──▶ salva PENDING ──POST /trade/pay──▶ Pagsmile
                                                  │                                 │
                                   PROCESSING + payUrl ◀───── trade_no, pay_url ────┘
Cliente abre a payUrl e paga no sandbox
Pagsmile ──POST /webhooks/pagsmile──▶ API ──POST /trade/query──▶ Pagsmile (confirma)
                                       └─▶ atualiza para APPROVED / FAILED / CANCELLED
```

### Estados do pagamento

`PENDING` → `PROCESSING` → `APPROVED` | `FAILED` | `CANCELLED`

`APPROVED`, `FAILED` e `CANCELLED` são **finais**: nenhum webhook repetido ou atrasado altera um estado final. A transição é feita por um `UPDATE ... WHERE status = ANY(permitidos)` atômico, o que evita condição de corrida entre a resposta do gateway e o webhook.

### Tratamento de erros de integração

| Situação                                                               | O que a API faz                                                                                                                                 |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Pagsmile **recusa** (ex.: dados inválidos, `out_trade_no` duplicado)   | Pagamento vira `FAILED`; resposta **422** com o `paymentId`                                                                                     |
| Pagsmile **indisponível** (timeout, rede, HTTP 5xx, resposta ilegível) | Pagamento fica `PENDING` (resultado desconhecido: a cobrança pode ter sido criada); resposta **502**; reconcilie com `POST /payments/{id}/sync` |

### Segurança do webhook

- O `notify_url` enviado à Pagsmile carrega um `token` secreto (`WEBHOOK_TOKEN`), comparado em tempo constante. Notificações sem o token recebem 401.
- O corpo da notificação **não é confiado**: a API usa só o `out_trade_no` e pergunta o status real à Pagsmile via `/trade/query`.
- **Idempotência**: notificações repetidas não geram nova mudança (a máquina de estados as ignora).
- Responde `success` (texto puro) como a Pagsmile exige; falhas temporárias retornam 500 para que ela reenvie.

## Endpoints

| Método | Rota                    | Descrição                                                             |
| ------ | ----------------------- | --------------------------------------------------------------------- |
| POST   | `/payments`             | Cria pagamento (aceita header `Idempotency-Key`)                      |
| GET    | `/payments`             | Lista com filtros: `status`, `buyerId`, `from`, `to`, `page`, `limit` |
| GET    | `/payments/{id}`        | Consulta um pagamento                                                 |
| GET    | `/payments/{id}/events` | Histórico de eventos (auditoria)                                      |
| POST   | `/payments/{id}/sync`   | Reconcilia o status com o gateway                                     |
| POST   | `/webhooks/pagsmile`    | Notificações da Pagsmile (protegido por token)                        |
| GET    | `/health`               | Verifica API e banco                                                  |

Rotas `/payments` exigem o header `x-api-key`. Formato único de erro: `{ "error": { "code", "message", "details?" } }`.

## Como executar

### Pré-requisito: credenciais do sandbox

Se não for possível criar conta no dashboard de testes da Pagsmile, a documentação disponibiliza credenciais públicas de teste para o sandbox (veja a nota na página de pagamento com cartão); o projeto funciona com elas.

### Opção A: Docker Compose (recomendado)

```bash
cp .env.example .env
# edite o .env: PAGSMILE_APP_ID, PAGSMILE_SECURITY_KEY, API_KEY e WEBHOOK_TOKEN
docker compose up --build
```

API em `http://localhost:3000`. As migrations rodam automaticamente na inicialização.

### Opção B: local

```bash
cp .env.example .env        # ajuste DATABASE_URL e as credenciais
npm install
npm run migrate             # cria as tabelas
npm run dev                 # http://localhost:3000
```

Precisa de um PostgreSQL acessível (ex.: `docker compose up db`).

### Variáveis de ambiente

Veja o `.env.example` (sem segredos). `API_KEY` e `WEBHOOK_TOKEN` precisam ter ao menos 16 caracteres; gere com `openssl rand -hex 24`. Se algo estiver faltando, a API **não inicia** e lista o que corrigir.

### Receber webhooks em ambiente local

A Pagsmile precisa alcançar sua máquina. Use um túnel (ex.: `ngrok http 3000`) e defina `PUBLIC_BASE_URL` com a URL pública. Sem isso o fluxo continua funcionando: use `POST /payments/{id}/sync` para atualizar o status manualmente.

## Swagger UI

- **http://localhost:3000/docs**: documentação interativa (todos os endpoints, schemas, exemplos e códigos de status).
- **http://localhost:3000/docs.json**: especificação OpenAPI.

Para testar: abra `/docs`, clique em **Authorize**, informe o valor de `API_KEY` e use _Try it out_. Exemplo de corpo para `POST /payments`:

```json
{
  "amount": 12.5,
  "description": "Pedido #1001",
  "buyerId": "cliente-42",
  "customer": {
    "name": "Maria Silva",
    "document": { "type": "CPF", "number": "11032341882" }
  }
}
```

Depois abra a `payUrl` retornada (ou use o `pixCopyPaste`) para concluir o pagamento no sandbox e consulte `GET /payments/{id}`.

## Testes

```bash
npm test
```

Os testes cobrem: validação (valor, CPF/CNPJ, campos extras, JSON malformado), autenticação, idempotência, contrato com a Pagsmile (headers, corpo, autenticação), recusa do gateway (422), gateway indisponível (502 e `/sync`), webhook com token inválido, repetido, atrasado, desconhecido e com payload mentiroso, filtros e paginação. Usam repositório e gateway em memória (sem banco e sem rede).

## Decisões técnicas e limitações

- **SQL puro com `pg`** em vez de ORM: menos camadas para explicar e fácil de auditar. Migrations simples em `/migrations`.
- **Valores em centavos** (`INTEGER`) no banco, evitando erro de ponto flutuante; a API expõe em reais.
- **CPF/CNPJ mascarado** nas respostas e removido dos logs.
- **Status do gateway**: `SUCCESS`, `PROCESSING` e `AUTHORIZED` estão na documentação da Pagsmile; `FAILED`, `CLOSED`, `CANCELLED` e `EXPIRED` são mapeados de forma defensiva. Qualquer status desconhecido é ignorado e logado, nunca presumido.
- **Assinatura do webhook** (`Pagsmile-Signature`): não é validada. A proteção é o token no `notify_url` somado à confirmação via `/trade/query`.
- Não há cancelamento nem estorno (fora do escopo do desafio).

## Uso de inteligência artificial

- **Ferramenta:** Claude (Anthropic), via chat.
- **Papel da IA:** a maior parte do código foi gerada com o Claude a partir dos meus pedidos: arquitetura inicial, rotas, service, repository, integração com a Pagsmile, webhook, migrations, documentação OpenAPI, testes automatizados, Dockerfile/Compose e o rascunho deste README. Também usei a IA para pesquisar soluções, entender conceitos e revisar implementações.
- **Minha participação:**
  - Estruturação e organização do projeto.
  - Configuração do ambiente de desenvolvimento e instalação das dependências.
  - Ajustes em partes da API REST (Node.js e TypeScript).
  - Integração com o PostgreSQL e estudo da persistência dos pagamentos.
  - Testes das rotas e validação das respostas da API.
  - Testei na prática, via Swagger e Docker Compose, a criação de um pagamento Pix no sandbox da Pagsmile: a API retornou 201 com status `PROCESSING` e uma `payUrl`, e o checkout do sandbox abriu com o ID da transação correspondente. A confirmação final (`APPROVED`) após pagar a `payUrl` **ainda não foi testada manualmente** por mim; esse caminho é coberto apenas pelos testes automatizados.
  - Configuração e execução do projeto e ajustes na documentação.
- **Revisão, validação e testes:** a suíte de testes passa (`npm test`); o fluxo foi exercitado contra um PostgreSQL real com um servidor simulando a Pagsmile (criação, idempotência, webhook repetido, gateway fora do ar); o contrato com a Pagsmile foi conferido na documentação oficial. Acompanhei as implementações com estudo e validação, buscando compreender o funcionamento de cada parte.

## API hospedada

Não há deploy.
