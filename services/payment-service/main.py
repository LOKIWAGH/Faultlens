
import os
import time
import logging
from uuid import UUID, uuid4
from decimal import Decimal
from pathlib import Path

import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from opentelemetry import metrics
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter

load_dotenv()

DATABASE_URL = os.environ["DATABASE_URL"]
OTLP_ENDPOINT = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4317")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("payment-service")

otel_resource = Resource.create({"service.name": "payment-service", "service.version": "0.1.0"})
metric_reader = PeriodicExportingMetricReader(
    OTLPMetricExporter(endpoint=OTLP_ENDPOINT, insecure=True),
    export_interval_millis=10000,
)
meter_provider = MeterProvider(resource=otel_resource, metric_readers=[metric_reader])
metrics.set_meter_provider(meter_provider)
meter = metrics.get_meter("payment-service")

http_request_duration_seconds = meter.create_histogram(
    name="http_request_duration",
    description="HTTP request duration in seconds",
    unit="s",
)
http_requests_total = meter.create_counter(
    name="http_requests",
    description="Total HTTP requests",
    unit="1",
)

app = FastAPI(title="Payment Service")


@app.middleware("http")
async def record_http_metrics(request: Request, call_next):
    start = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        route = request.scope.get("route")
        route_path = getattr(route, "path", request.url.path)
        attrs = {
            "service.name": "payment-service",
            "http.method": request.method,
            "http.route": route_path,
            "http.status_code": str(status_code),
        }
        http_request_duration_seconds.record(time.perf_counter() - start, attrs)
        http_requests_total.add(1, attrs)


def get_db():
    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        connect_timeout=5
    )


class PaymentRequest(BaseModel):
    order_id: UUID
    amount: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    simulate_failure: bool = False


@app.get("/health")
def health_check():
    try:
        with get_db() as conn:
            conn.execute("SELECT 1")

        return {
            "status": "ok",
            "service": "payment-service",
            "database": "connected"
        }

    except psycopg.Error:
        raise HTTPException(503, "Database unavailable")


@app.post("/payments")
def process_payment(request: PaymentRequest):
    payment_id = uuid4()

    status = (
        "FAILED" if request.simulate_failure
        else "SUCCESS"
    )

    try:
        with get_db() as conn:
            order = conn.execute(
                "SELECT amount FROM orders WHERE id = %s",
                (request.order_id,)
            ).fetchone()

            if not order:
                raise HTTPException(404, "Order not found")

            if order["amount"] != request.amount:
                raise HTTPException(400, "Amount mismatch")

            payment = conn.execute(
                """
                INSERT INTO payments
                    (id, order_id, amount, status)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (order_id) DO NOTHING
                RETURNING *
                """,
                (
                    payment_id,
                    request.order_id,
                    request.amount,
                    status
                )
            ).fetchone()

            if not payment:
                payment = conn.execute(
                    "SELECT * FROM payments WHERE order_id = %s",
                    (request.order_id,)
                ).fetchone()

        logger.info(
            "Payment processed order_id=%s status=%s",
            request.order_id,
            payment["status"]
        )

        return payment

    except psycopg.Error:
        logger.exception(
            "Payment database failure order_id=%s",
            request.order_id
        )
        raise HTTPException(503, "Payment database unavailable")
