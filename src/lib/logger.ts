import pino from "pino";

// Logs estruturados (JSON). Campos sensíveis são removidos automaticamente.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: [
      "req.headers.authorization",
      'req.headers["x-api-key"]',
      "*.documentNumber",
      "*.security_key",
    ],
    censor: "[REDACTED]",
  },
});
