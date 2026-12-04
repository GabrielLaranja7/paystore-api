import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { UnauthorizedError } from "../lib/errors";

// Autenticação por chave de API no header x-api-key (comparação em tempo constante).
export function apiKeyAuth(expectedKey: string): RequestHandler {
  const expected = Buffer.from(expectedKey);
  return (req, _res, next) => {
    const provided = req.header("x-api-key");
    if (!provided) return next(new UnauthorizedError("Header x-api-key ausente"));
    const given = Buffer.from(provided);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return next(new UnauthorizedError("x-api-key inválida"));
    }
    next();
  };
}
