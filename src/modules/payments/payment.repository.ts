import type { Pool } from "pg";
import type {
  ListFilters,
  NewPayment,
  Payment,
  PaymentEvent,
  PaymentStatus,
} from "./payment.types";
import { ALLOWED_TRANSITIONS } from "./payment.types";

export class DuplicateIdempotencyKeyError extends Error {
  constructor() {
    super("idempotency_key duplicada");
  }
}

export interface StatusUpdate {
  gatewayTradeNo?: string | null;
  payUrl?: string | null;
  pixCopyPaste?: string | null;
  failureReason?: string | null;
}

// Contrato de persistência. O service depende desta interface (e não do Postgres),
// o que permite testar a regra de negócio com um repositório em memória.
export interface PaymentRepository {
  insert(data: NewPayment): Promise<Payment>;
  findById(id: string): Promise<Payment | null>;
  findByIdempotencyKey(key: string): Promise<Payment | null>;
  list(filters: ListFilters): Promise<{ items: Payment[]; total: number }>;
  /** Atualização condicional e atômica: só aplica se o status atual permitir a transição. */
  transition(id: string, to: PaymentStatus, update?: StatusUpdate): Promise<Payment | null>;
  /** Atualiza só campos de diagnóstico, sem mudar o status. */
  annotate(id: string, update: StatusUpdate): Promise<Payment | null>;
  addEvent(
    paymentId: string,
    type: string,
    fromStatus: PaymentStatus | null,
    toStatus: PaymentStatus | null,
    payload?: unknown,
  ): Promise<void>;
  listEvents(paymentId: string): Promise<PaymentEvent[]>;
}

interface PaymentRow {
  id: string;
  amount_cents: number;
  currency: string;
  description: string;
  buyer_id: string;
  customer_name: string;
  document_type: "CPF" | "CNPJ";
  document_number: string;
  status: PaymentStatus;
  gateway_trade_no: string | null;
  pay_url: string | null;
  pix_copy_paste: string | null;
  failure_reason: string | null;
  idempotency_key: string | null;
  created_at: Date;
  updated_at: Date;
}

const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  amountCents: r.amount_cents,
  currency: r.currency,
  description: r.description,
  buyerId: r.buyer_id,
  customerName: r.customer_name,
  documentType: r.document_type,
  documentNumber: r.document_number,
  status: r.status,
  gatewayTradeNo: r.gateway_trade_no,
  payUrl: r.pay_url,
  pixCopyPaste: r.pix_copy_paste,
  failureReason: r.failure_reason,
  idempotencyKey: r.idempotency_key,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class PgPaymentRepository implements PaymentRepository {
  constructor(private readonly pool: Pool) {}

  async insert(data: NewPayment): Promise<Payment> {
    try {
      const { rows } = await this.pool.query<PaymentRow>(
        `INSERT INTO payments
           (amount_cents, description, buyer_id, customer_name, document_type, document_number, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          data.amountCents,
          data.description,
          data.buyerId,
          data.customerName,
          data.documentType,
          data.documentNumber,
          data.idempotencyKey,
        ],
      );
      return toPayment(rows[0]);
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw new DuplicateIdempotencyKeyError();
      throw err;
    }
  }

  async findById(id: string): Promise<Payment | null> {
    const { rows } = await this.pool.query<PaymentRow>("SELECT * FROM payments WHERE id = $1", [id]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async findByIdempotencyKey(key: string): Promise<Payment | null> {
    const { rows } = await this.pool.query<PaymentRow>(
      "SELECT * FROM payments WHERE idempotency_key = $1",
      [key],
    );
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async list(f: ListFilters): Promise<{ items: Payment[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (f.status) add("status = ?", f.status);
    if (f.buyerId) add("buyer_id = ?", f.buyerId);
    if (f.from) add("created_at >= ?", f.from);
    if (f.to) add("created_at <= ?", f.to);
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const total = await this.pool.query<{ count: string }>(
      `SELECT count(*) FROM payments ${clause}`,
      params,
    );
    const { rows } = await this.pool.query<PaymentRow>(
      `SELECT * FROM payments ${clause} ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, f.limit, (f.page - 1) * f.limit],
    );
    return { items: rows.map(toPayment), total: Number(total.rows[0].count) };
  }

  async transition(id: string, to: PaymentStatus, u: StatusUpdate = {}): Promise<Payment | null> {
    const allowedFrom = (Object.keys(ALLOWED_TRANSITIONS) as PaymentStatus[]).filter((from) =>
      ALLOWED_TRANSITIONS[from].includes(to),
    );
    const { rows } = await this.pool.query<PaymentRow>(
      `UPDATE payments SET
         status = $2,
         gateway_trade_no = COALESCE($3, gateway_trade_no),
         pay_url = COALESCE($4, pay_url),
         failure_reason = COALESCE($5, failure_reason),
         pix_copy_paste = COALESCE($7, pix_copy_paste),
         updated_at = now()
       WHERE id = $1 AND status = ANY($6::payment_status[])
       RETURNING *`,
      [id, to, u.gatewayTradeNo ?? null, u.payUrl ?? null, u.failureReason ?? null, allowedFrom, u.pixCopyPaste ?? null],
    );
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async annotate(id: string, u: StatusUpdate): Promise<Payment | null> {
    const { rows } = await this.pool.query<PaymentRow>(
      `UPDATE payments SET
         failure_reason = COALESCE($2, failure_reason),
         gateway_trade_no = COALESCE($3, gateway_trade_no),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, u.failureReason ?? null, u.gatewayTradeNo ?? null],
    );
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async addEvent(
    paymentId: string,
    type: string,
    fromStatus: PaymentStatus | null,
    toStatus: PaymentStatus | null,
    payload?: unknown,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO payment_events (payment_id, type, from_status, to_status, payload)
       VALUES ($1, $2, $3, $4, $5)`,
      [paymentId, type, fromStatus, toStatus, payload === undefined ? null : JSON.stringify(payload)],
    );
  }

  async listEvents(paymentId: string): Promise<PaymentEvent[]> {
    const { rows } = await this.pool.query(
      `SELECT id, payment_id, type, from_status, to_status, payload, created_at
         FROM payment_events WHERE payment_id = $1 ORDER BY created_at ASC`,
      [paymentId],
    );
    return rows.map((r) => ({
      id: r.id,
      paymentId: r.payment_id,
      type: r.type,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      payload: r.payload,
      createdAt: r.created_at,
    }));
  }
}
