# FaultLens — Application Layer

## Implemented Features

- FastAPI Order Service
- FastAPI Payment Service
- PostgreSQL 16 integration
- Persistent order and payment records
- Simulated payment success and failure
- Controlled database slowdown using `pg_sleep()`
- Fault activation and deactivation
- Health endpoints
- Application logging and error handling
- OpenTelemetry instrumentation dependencies

## Service Configuration

| Service | Port |
|---|---|
| Order Service | 8001 |
| Payment Service | 8002 |
| PostgreSQL | 5432 |

## API Endpoints

| Method | Endpoint | Service |
|---|---|---|
| POST | /orders | Order |
| GET | /orders/{order_id} | Order |
| POST | /payments | Payment |
| GET | /health | Both |
| POST | /fault/enable | Order |
| POST | /fault/disable | Order |
| GET | /fault/status | Order |

## Setup

1. Configure `.env` using `.env.example`.
2. Start PostgreSQL using `docker compose up -d postgres`.
3. Install the dependencies from both requirements.txt files.
4. Start Payment Service on port 8002.
5. Start Order Service on port 8001.

From the repository root:

```bash
python -m uvicorn main:app --app-dir services/payment-service --port 8002
```

```bash
python -m uvicorn main:app --app-dir services/order-service --port 8001
```

## Verified Fault Injection Results

| Scenario | Latency |
|---|---:|
| Normal operation | 2759.20 ms |
| Database slowdown | 7723.07 ms |
| After recovery | 2665.44 ms |

Additional injected latency: 4963.87 ms.

Successful and failed payment scenarios have been verified.

## Integration Notes

- Fault injection is disabled by default.
- Payments are simulated; no real payment gateway is used.
- Fault control endpoints are intended for local demonstrations.
- OpenTelemetry collector configuration and trace verification remain part of final integration.
- Both application services currently run locally, while PostgreSQL runs in Docker.