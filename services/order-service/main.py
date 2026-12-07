
import os
import time
import logging
import asyncio
from uuid import UUID, uuid4
from decimal import Decimal
from pathlib import Path

import httpx
import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv

from fastapi import FastAPI, HTTPException, Query, Request
from pydantic import BaseModel, Field

from opentelemetry import trace, metrics
from opentelemetry.sdk.resources import Resource

from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (
    OTLPSpanExporter,
)

from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import (
    OTLPMetricExporter,
)

from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
from opentelemetry.exporter.otlp.proto.grpc._log_exporter import (
    OTLPLogExporter,
)

from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor


# --------------------------------------------------
# Environment and application configuration
# --------------------------------------------------

load_dotenv()

DATABASE_URL = os.environ["DATABASE_URL"]

PAYMENT_SERVICE_URL = os.getenv(
    "PAYMENT_SERVICE_URL",
    "http://localhost:8002",
)

PAYMENT_TIMEOUT = float(
    os.getenv("PAYMENT_TIMEOUT_SECONDS", "15")
)


# --------------------------------------------------
# Logging configuration
# --------------------------------------------------

logging.basicConfig(level=logging.INFO)

logger = logging.getLogger("order-service")


# --------------------------------------------------
# OpenTelemetry configuration
# --------------------------------------------------

OTLP_ENDPOINT = os.getenv(
    "OTEL_EXPORTER_OTLP_ENDPOINT",
    "http://localhost:4317",
)

resource = Resource.create({
    "service.name": "order-service",
    "service.version": "0.1.0",
})


# Traces -> Tempo through OTel Collector

tracer_provider = TracerProvider(resource=resource)

tracer_provider.add_span_processor(
    BatchSpanProcessor(
        OTLPSpanExporter(
            endpoint=OTLP_ENDPOINT,
            insecure=True,
        ),
        schedule_delay_millis=1000,
    )
)

trace.set_tracer_provider(tracer_provider)


# Metrics -> OTel Collector -> Prometheus

metric_reader = PeriodicExportingMetricReader(
    OTLPMetricExporter(
        endpoint=OTLP_ENDPOINT,
        insecure=True,
    ),
    export_interval_millis=10000,
)

meter_provider = MeterProvider(
    resource=resource,
    metric_readers=[metric_reader],
)

metrics.set_meter_provider(meter_provider)


# Logs -> Loki through OTel Collector

logger_provider = LoggerProvider(resource=resource)

logger_provider.add_log_record_processor(
    BatchLogRecordProcessor(
        OTLPLogExporter(
            endpoint=OTLP_ENDPOINT,
            insecure=True,
        ),
        schedule_delay_millis=1000,
    )
)

otel_logging_handler = LoggingHandler(
    level=logging.INFO,
    logger_provider=logger_provider,
)

logging.getLogger().addHandler(otel_logging_handler)


# --------------------------------------------------
# Custom telemetry metrics
# --------------------------------------------------

meter = metrics.get_meter("order-service")

request_counter = meter.create_counter(
    name="faultlens_test_requests",
    description="Number of FaultLens telemetry test requests",
    unit="1",
)

request_duration = meter.create_histogram(
    name="faultlens_test_request_duration_ms",
    description="Duration of FaultLens telemetry test requests",
    unit="ms",
)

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


# --------------------------------------------------
# FastAPI application
# --------------------------------------------------

app = FastAPI(title="Order Service")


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
            "service.name": "order-service",
            "http.method": request.method,
            "http.route": route_path,
            "http.status_code": str(status_code),
        }
        http_request_duration_seconds.record(time.perf_counter() - start, attrs)
        http_requests_total.add(1, attrs)

tracer = trace.get_tracer("order-service")


# --------------------------------------------------
# Database connection
# --------------------------------------------------

def get_db():
    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        connect_timeout=5,
    )


# --------------------------------------------------
# Request models
# --------------------------------------------------

class OrderRequest(BaseModel):
    customer_name: str = Field(min_length=1, max_length=100)
    item_name: str = Field(min_length=1, max_length=150)
    quantity: int = Field(gt=0)
    amount: Decimal = Field(
        gt=0,
        max_digits=10,
        decimal_places=2,
    )
    simulate_payment_failure: bool = False


class FaultRequest(BaseModel):
    delay_seconds: int = Field(default=5, ge=1, le=30)


# --------------------------------------------------
# Database fault injection
# --------------------------------------------------

def inject_database_fault(conn):
    fault = conn.execute(
        """
        SELECT enabled, delay_seconds
        FROM fault_config
        WHERE fault_name = 'database_slowdown'
        """
    ).fetchone()

    if fault and fault["enabled"]:
        delay = fault["delay_seconds"]

        logger.warning(
            "Database slowdown active delay_seconds=%s",
            delay,
        )

        conn.execute("SELECT pg_sleep(%s)", (delay,))


# --------------------------------------------------
# Health endpoint
# --------------------------------------------------

@app.get("/health")
def health_check():
    try:
        with get_db() as conn:
            conn.execute("SELECT 1")

        return {
            "status": "ok",
            "service": "order-service",
            "database": "connected",
        }

    except psycopg.Error:
        logger.exception("Order service database health check failed")
        raise HTTPException(503, "Database unavailable")


# --------------------------------------------------
# Create order
# --------------------------------------------------

@app.post("/orders")
def create_order(request: OrderRequest):
    start = time.perf_counter()
    order_id = uuid4()

    try:
        with get_db() as conn:
            inject_database_fault(conn)

            conn.execute(
                """
                INSERT INTO orders
                    (id, customer_name, item_name,
                     quantity, amount, status)
                VALUES (%s, %s, %s, %s, %s, 'PENDING')
                """,
                (
                    order_id,
                    request.customer_name,
                    request.item_name,
                    request.quantity,
                    request.amount,
                ),
            )

        logger.info("Order created order_id=%s", order_id)

        payment_status = "UNKNOWN"
        order_status = "PAYMENT_UNKNOWN"

        try:
            response = httpx.post(
                f"{PAYMENT_SERVICE_URL}/payments",
                json={
                    "order_id": str(order_id),
                    "amount": str(request.amount),
                    "simulate_failure":
                        request.simulate_payment_failure,
                },
                timeout=PAYMENT_TIMEOUT,
            )

            response.raise_for_status()
            payment = response.json()

            payment_status = payment["status"]

            if payment_status == "SUCCESS":
                order_status = "CONFIRMED"
            elif payment_status == "FAILED":
                order_status = "PAYMENT_FAILED"

        except httpx.TimeoutException:
            logger.warning(
                "Payment timeout order_id=%s",
                order_id,
            )

        except (httpx.HTTPError, ValueError, KeyError):
            logger.exception(
                "Payment service error order_id=%s",
                order_id,
            )

        with get_db() as conn:
            conn.execute(
                """
                UPDATE orders
                SET status = %s, updated_at = NOW()
                WHERE id = %s
                """,
                (order_status, order_id),
            )

        latency = round(
            (time.perf_counter() - start) * 1000,
            2,
        )

        request_counter.add(1)
        request_duration.record(latency)

        logger.info(
            "Order completed order_id=%s status=%s latency_ms=%s",
            order_id,
            order_status,
            latency,
        )

        return {
            "order_id": order_id,
            "customer_name": request.customer_name,
            "item_name": request.item_name,
            "quantity": request.quantity,
            "amount": request.amount,
            "order_status": order_status,
            "payment_status": payment_status,
            "latency_ms": latency,
        }

    except psycopg.Error:
        logger.exception(
            "Order database failure order_id=%s",
            order_id,
        )
        raise HTTPException(503, "Order database unavailable")


# --------------------------------------------------
# Get order
# --------------------------------------------------

@app.get("/orders/{order_id}")
def get_order(order_id: UUID):
    try:
        with get_db() as conn:
            order = conn.execute(
                """
                SELECT orders.*,
                       payments.status AS payment_status
                FROM orders
                LEFT JOIN payments
                    ON payments.order_id = orders.id
                WHERE orders.id = %s
                """,
                (order_id,),
            ).fetchone()

        if not order:
            raise HTTPException(404, "Order not found")

        return order

    except psycopg.Error:
        logger.exception(
            "Order lookup database failure order_id=%s",
            order_id,
        )
        raise HTTPException(503, "Database unavailable")


# --------------------------------------------------
# Enable database fault
# --------------------------------------------------

@app.post("/fault/enable")
def enable_fault(request: FaultRequest):
    try:
        with get_db() as conn:
            conn.execute(
                """
                UPDATE fault_config
                SET enabled = TRUE, delay_seconds = %s
                WHERE fault_name = 'database_slowdown'
                """,
                (request.delay_seconds,),
            )

        logger.warning(
            "Database fault enabled delay_seconds=%s",
            request.delay_seconds,
        )

        return {
            "fault": "database_slowdown",
            "enabled": True,
            "delay_seconds": request.delay_seconds,
        }

    except psycopg.Error:
        logger.exception("Failed to enable database fault")
        raise HTTPException(503, "Database unavailable")


# --------------------------------------------------
# Disable database fault
# --------------------------------------------------

@app.post("/fault/disable")
def disable_fault():
    try:
        with get_db() as conn:
            conn.execute(
                """
                UPDATE fault_config
                SET enabled = FALSE
                WHERE fault_name = 'database_slowdown'
                """
            )

        logger.info("Database fault disabled")

        return {
            "fault": "database_slowdown",
            "enabled": False,
        }

    except psycopg.Error:
        logger.exception("Failed to disable database fault")
        raise HTTPException(503, "Database unavailable")


# --------------------------------------------------
# Database fault status
# --------------------------------------------------

@app.get("/fault/status")
def fault_status():
    try:
        with get_db() as conn:
            return conn.execute(
                """
                SELECT * FROM fault_config
                WHERE fault_name = 'database_slowdown'
                """
            ).fetchone()

    except psycopg.Error:
        logger.exception("Failed to read database fault status")
        raise HTTPException(503, "Database unavailable")


# --------------------------------------------------
# FaultLens telemetry test endpoint
# --------------------------------------------------

@app.get("/test/telemetry")
async def telemetry_test(
    delay_ms: int = Query(default=50, ge=0, le=5000),
):
    start_time = time.perf_counter()

    with tracer.start_as_current_span(
        "faultlens.telemetry_test"
    ) as span:

        span.set_attribute(
            "faultlens.test.delay_ms",
            delay_ms,
        )

        span.set_attribute(
            "service.name",
            "order-service",
        )

        logger.info(
            "FaultLens telemetry test request received",
            extra={
                "test_endpoint": "/test/telemetry",
                "delay_ms": delay_ms,
            },
        )

        await asyncio.sleep(delay_ms / 1000)

        duration_ms = (
            time.perf_counter() - start_time
        ) * 1000

        request_counter.add(1)

        request_duration.record(duration_ms)

        logger.info(
            "FaultLens telemetry test request completed",
            extra={
                "duration_ms": round(duration_ms, 2),
            },
        )

        span.set_attribute(
            "faultlens.test.duration_ms",
            round(duration_ms, 2),
        )

    return {
        "status": "ok",
        "service": "order-service",
        "delay_ms": delay_ms,
        "duration_ms": round(duration_ms, 2),
    }


# --------------------------------------------------
# Instrument FastAPI requests with OpenTelemetry
# --------------------------------------------------

FastAPIInstrumentor.instrument_app(
    app,
    tracer_provider=tracer_provider,
    meter_provider=meter_provider,
)
