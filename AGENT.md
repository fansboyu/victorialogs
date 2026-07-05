# Lightweight VictoriaLogs Agent Guide

## Goal

Build a lightweight, Docker-friendly log collection and customer-facing log viewing system with this route:

```text
Fluent Bit -> VictoriaLogs -> Custom API -> Custom UI
```

Grafana can be added later for internal operations, but the customer-facing interface must use the custom API and custom UI.

## Architecture

```text
Application logs
  -> Fluent Bit
  -> VictoriaLogs
  -> log-api
  -> log-ui
```

### Responsibilities

- `Fluent Bit`: collect logs from files, Docker logs, system logs, or Kubernetes node logs and forward them to VictoriaLogs.
- `VictoriaLogs`: store, index, compress, and query logs with LogsQL.
- `log-api`: own authentication boundary, tenant filtering, query templates, time range limits, field masking, and VictoriaLogs HTTP API calls.
- `log-ui`: provide a simple customer-facing log search interface. It must not connect directly to VictoriaLogs.

## Technical Decisions

- Use Docker Compose for local and small production deployments.
- Start with a single-node VictoriaLogs instance.
- Use Fluent Bit as the default collector.
- Do not introduce Vector, Kafka, Elasticsearch, or ClickHouse in the first version.
- Use structured JSON logs when possible.
- Keep dynamic high-cardinality fields such as `trace_id`, `request_id`, `user_id`, and `ip` as normal fields, not stream labels.
- Use low-cardinality stream fields such as `service`, `env`, and `host`.

## API Rules

The UI calls `log-api`, and `log-api` calls VictoriaLogs.

The API must:

- Reject very large time ranges.
- Limit returned rows.
- Build LogsQL from safe query parameters instead of accepting raw LogsQL from customers.
- Mask sensitive fields before returning logs to the UI.
- Keep VictoriaLogs private inside the Docker network.

## Default Query Parameters

- Default time range: last 15 minutes.
- Maximum time range: 24 hours.
- Default limit: 100 rows.
- Maximum limit: 1000 rows.

## Sensitive Fields

The API should mask obvious sensitive fields, including:

- `password`
- `passwd`
- `token`
- `authorization`
- `cookie`
- `secret`
- `api_key`
- `apikey`

## Local Development

Run the stack:

```powershell
docker compose up --build
```

Open:

```text
http://localhost:3001
```

VictoriaLogs is exposed on `localhost:9428` for local testing only. In production, do not expose it publicly.

## Production Notes

- Mount persistent storage for VictoriaLogs.
- Set explicit retention and disk limits.
- Put `log-api` behind authentication before exposing it to customers.
- Add TLS and reverse proxy at the deployment edge.
- Add Grafana later only for internal operational dashboards.
