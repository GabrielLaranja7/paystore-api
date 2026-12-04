// Erros de aplicação com status HTTP e código estável para o cliente da API.
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado") {
    super(404, "NOT_FOUND", message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Credenciais ausentes ou inválidas") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ValidationError extends AppError {
  constructor(details: unknown, message = "Dados inválidos") {
    super(400, "VALIDATION_ERROR", message, details);
  }
}

// A Pagsmile respondeu, mas recusou a operação (ex.: dados inválidos, out_trade_no duplicado).
export class GatewayRejectedError extends Error {
  constructor(
    message: string,
    public readonly subCode?: string,
  ) {
    super(message);
    this.name = "GatewayRejectedError";
  }
}

// Não foi possível obter uma resposta confiável (timeout, rede, 5xx, resposta ilegível).
// O resultado no gateway é DESCONHECIDO: por isso o pagamento não é marcado como falho.
export class GatewayUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GatewayUnavailableError";
  }
}
