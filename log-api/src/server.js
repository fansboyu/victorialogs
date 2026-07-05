import Fastify from "fastify";
import { z } from "zod";

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";
const victoriaLogsUrl = process.env.VICTORIA_LOGS_URL || "http://localhost:9428";
const maxQueryHours = Number(process.env.MAX_QUERY_HOURS || 24);
const defaultLimit = Number(process.env.DEFAULT_LIMIT || 100);
const maxLimit = Number(process.env.MAX_LIMIT || 1000);

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || "info"
  }
});

const sensitiveKeys = new Set([
  "password",
  "passwd",
  "token",
  "authorization",
  "cookie",
  "secret",
  "api_key",
  "apikey"
]);

const logsQuerySchema = z.object({
  service: z.string().trim().max(200).optional().default(""),
  level: z.string().trim().max(50).optional().default(""),
  keyword: z.string().trim().max(200).optional().default(""),
  trace_id: z.string().trim().max(200).optional().default(""),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(maxLimit).optional().default(defaultLimit)
});

app.get("/health", async () => ({ ok: true }));

app.get("/api/logs", async (request, reply) => {
  const params = normalizeQuery(request.query);
  const query = buildLogsQL(params);
  const body = new URLSearchParams({
    query,
    start: params.from.toISOString(),
    end: params.to.toISOString(),
    limit: String(params.limit),
    timeout: "10s"
  });

  const response = await fetch(`${victoriaLogsUrl}/select/logsql/query`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body
  });

  const text = await response.text();
  if (!response.ok) {
    reply.code(response.status);
    return {
      error: "victoria_logs_query_failed",
      details: text.slice(0, 500)
    };
  }

  return {
    query,
    from: params.from.toISOString(),
    to: params.to.toISOString(),
    limit: params.limit,
    items: parseVictoriaLogsResponse(text).map(maskSensitiveFields)
  };
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);

  if (error.statusCode && error.code) {
    reply.code(error.statusCode).send({
      error: error.code,
      message: error.message
    });
    return;
  }

  if (error instanceof z.ZodError) {
    reply.code(400).send({
      error: "invalid_query",
      message: "Invalid query parameters.",
      details: error.issues
    });
    return;
  }

  reply.code(500).send({
    error: "internal_error",
    message: "Internal server error."
  });
});

function normalizeQuery(query) {
  const parsed = logsQuerySchema.parse(query);
  const now = new Date();
  const to = parseDate(parsed.to, now);
  const from = parseDate(parsed.from, new Date(to.getTime() - 15 * 60 * 1000));

  if (from >= to) {
    throw clientError("invalid_time_range", "`from` must be earlier than `to`.");
  }

  const rangeHours = (to.getTime() - from.getTime()) / 36e5;
  if (rangeHours > maxQueryHours) {
    throw clientError("time_range_too_large", `Time range cannot exceed ${maxQueryHours} hours.`);
  }

  return {
    service: parsed.service,
    level: parsed.level,
    keyword: parsed.keyword,
    traceId: parsed.trace_id,
    from,
    to,
    limit: parsed.limit
  };
}

function buildLogsQL(params) {
  const filters = [];
  const streamFilters = [];

  if (params.service) {
    streamFilters.push(`service=${quoteLogsQL(params.service)}`);
  }

  if (params.level) {
    filters.push(`level:=${quoteLogsQL(params.level)}`);
  }

  if (params.traceId) {
    filters.push(`trace_id:=${quoteLogsQL(params.traceId)}`);
  }

  if (params.keyword) {
    filters.push(quoteLogsQL(params.keyword));
  }

  if (streamFilters.length > 0) {
    filters.unshift(`{${streamFilters.join(",")}}`);
  }

  return filters.length > 0 ? filters.join(" ") : "*";
}

function parseDate(value, fallback) {
  if (!value) {
    return fallback;
  }

  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw clientError("invalid_date", "Dates must be ISO-8601 compatible.");
  }

  return date;
}

function quoteLogsQL(value) {
  return JSON.stringify(String(value));
}

function parseVictoriaLogsResponse(text) {
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { message: line };
      }
    });
}

function maskSensitiveFields(value) {
  if (Array.isArray(value)) {
    return value.map(maskSensitiveFields);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        sensitiveKeys.has(key.toLowerCase()) ? "***" : maskSensitiveFields(nested)
      ])
    );
  }

  return value;
}

function clientError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = 400;
  return error;
}

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
