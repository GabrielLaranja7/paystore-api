import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `Rota ${req.method} ${req.path} não existe` } });
};

// Formato único de erro: { error: { code, message, details? } }
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
    });
    return;
  }
  // JSON malformado enviado pelo cliente (body-parser)
  if ((err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Corpo da requisição não é um JSON válido" } });
    return;
  }
  if ((err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Corpo da requisição muito grande" } });
    return;
  }
  // Erro inesperado: loga o detalhe, mas não vaza nada para o cliente.
  logger.error({ err, path: req.path }, "erro não tratado");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erro interno do servidor" } });
};
