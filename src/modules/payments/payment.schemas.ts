import { z } from "zod";
import { isValidCnpj, isValidCpf, normalizeDocument } from "../../lib/document";
import { PAYMENT_STATUSES } from "./payment.types";

// Valor em reais (ex.: 12.5). Limites da Pagsmile para Pix: 0,10 a 50.000,00 BRL.
const amount = z
  .number({ invalid_type_error: "amount deve ser um número" })
  .min(0.1, "valor mínimo é 0.10")
  .max(50000, "valor máximo é 50000")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "use no máximo 2 casas decimais");

export const createPaymentSchema = z
  .object({
    amount,
    description: z.string().trim().min(1, "obrigatório").max(128),
    buyerId: z.string().trim().min(1, "obrigatório").max(64),
    customer: z.object({
      name: z.string().trim().min(1, "obrigatório").max(120),
      document: z.object({
        type: z.enum(["CPF", "CNPJ"]),
        number: z.string().trim().min(11).max(18),
      }),
    }),
  })
  .strict()
  .superRefine((data, ctx) => {
    const { type, number } = data.customer.document;
    const valid = type === "CPF" ? isValidCpf(number) : isValidCnpj(number);
    if (!valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customer", "document", "number"],
        message: `${type} inválido`,
      });
    }
  });

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "mínimo 8 caracteres")
  .max(128, "máximo 128 caracteres")
  .regex(/^[A-Za-z0-9_\-:.]+$/, "use apenas letras, números e _ - : .");

export const idParamSchema = z.object({ id: z.string().uuid("id deve ser um UUID") });

export const listQuerySchema = z
  .object({
    status: z.enum(PAYMENT_STATUSES).optional(),
    buyerId: z.string().trim().min(1).max(64).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: "from deve ser anterior a to",
    path: ["from"],
  });

export function toNewPayment(input: CreatePaymentInput, idempotencyKey: string | null) {
  return {
    amountCents: Math.round(input.amount * 100),
    description: input.description,
    buyerId: input.buyerId,
    customerName: input.customer.name,
    documentType: input.customer.document.type,
    documentNumber: normalizeDocument(input.customer.document.number),
    idempotencyKey,
  };
}
