/**
 * Padronização de erros de aplicação, mensagens seguras em pt-BR e sanitização de logs.
 * Nunca expõe segredos, stack traces ou detalhes internos de banco no frontend.
 */

export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_CONFIGURED"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "EXTERNAL_INTEGRATION_ERROR"
  | "INTERNAL_ERROR";

const DEFAULT_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Sua sessão não está autenticada. Faça login para continuar.",
  FORBIDDEN: "Você não tem permissão para executar esta operação.",
  NOT_CONFIGURED: "Integração de ambiente pendente de configuração.",
  VALIDATION_ERROR: "Verifique os campos informados e tente novamente.",
  NOT_FOUND: "Registro solicitado não foi encontrado.",
  CONFLICT: "Operação não concluída devido a conflito de dados ou duplicidade.",
  EXTERNAL_INTEGRATION_ERROR: "Serviço externo temporariamente indisponível.",
  INTERNAL_ERROR: "Não foi possível concluir a solicitação. Tente novamente.",
};

const HTTP_STATUS_BY_CODE: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_CONFIGURED: 503,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  EXTERNAL_INTEGRATION_ERROR: 502,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly httpStatus: number;
  readonly userMessage: string;

  constructor(
    code: AppErrorCode,
    userMessage?: string,
    options?: { cause?: unknown; httpStatus?: number },
  ) {
    const safeMessage = userMessage ?? DEFAULT_MESSAGES[code];
    super(safeMessage, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.userMessage = safeMessage;
    this.httpStatus = options?.httpStatus ?? HTTP_STATUS_BY_CODE[code];
  }
}

export interface SafeErrorResponse {
  ok: false;
  error: {
    code: AppErrorCode;
    message: string;
  };
}

export function toSafeErrorResponse(error: unknown): {
  status: number;
  body: SafeErrorResponse;
} {
  if (error instanceof AppError) {
    return {
      status: error.httpStatus,
      body: {
        ok: false,
        error: {
          code: error.code,
          message: error.userMessage,
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: DEFAULT_MESSAGES.INTERNAL_ERROR,
      },
    },
  };
}

const SENSITIVE_KEY_PATTERN =
  /(pass(word)?|token|secret|api[_-]?key|service[_-]?role|authorization|cookie|transcript|audio|message[_-]?body)/i;

/**
 * Redige campos sensíveis antes de persistir logs técnicos mínimos ou emitir eventos.
 */
export function sanitizeForLog(input: unknown, depth = 0): unknown {
  if (depth > 5) return "[TRUNCATED]";
  if (input === null || input === undefined) return input;
  if (typeof input !== "object") return input;

  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForLog(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = sanitizeForLog(value, depth + 1);
    }
  }
  return out;
}

