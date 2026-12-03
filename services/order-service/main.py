
import os
import logging
import time
from uuid import UUID, uuid4
from decimal import Decimal
from pathlib import Path

import httpx
import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

DATABASE_URL = os.environ["DATABASE_URL"]

PAYMENT_SERVICE_URL = os.getenv(
    "PAYMENT_SERVICE_URL",
    "http://localhost:8002"
)

PAYMENT_TIMEOUT = float(
    os.getenv("PAYMENT_TIMEOUT_SECONDS", "15")
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("order-service")

app = FastAPI(title="Order Service")


def get_db():
    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        connect_timeout=5
    )


class OrderRequest(BaseModel):
    customer_name: str = Field(min_length=1, max_length=100)
    item_name: str = Field(min_length=1, max_length=150)
    quantity: int = Field(gt=0)
    amount: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    simulate_payment_failure: bool = False


class FaultRequest(BaseModel):
    delay_seconds: int = Field(default=5, ge=1, le=30)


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
            delay
        )

        conn.execute("SELECT pg_sleep(%s)", (delay,))


@app.get("/health")
def health_check():
    try:
        with get_db() as conn:
            conn.execute("SELECT 1")

        return {
            "status": "ok",
            "service": "order-service",
            "database": "connected"
        }

    except psycopg.Error:
        raise HTTPException(503, "Database unavailable")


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
                    request.amount
                )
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
                        request.simulate_payment_failure
                },
                timeout=PAYMENT_TIMEOUT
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
                "Payment timeout order_id=%s", order_id
            )

        except (httpx.HTTPError, ValueError, KeyError):
            logger.exception(
                "Payment service error order_id=%s",
                order_id
            )

        with get_db() as conn:
            conn.execute(
                """
                UPDATE orders
                SET status = %s, updated_at = NOW()
                WHERE id = %s
                """,
                (order_status, order_id)
            )

        latency = round(
            (time.perf_counter() - start) * 1000, 2
        )

        logger.info(
            "Order completed order_id=%s status=%s latency_ms=%s",
            order_id,
            order_status,
            latency
        )

        return {
            "order_id": order_id,
            "customer_name": request.customer_name,
            "item_name": request.item_name,
            "quantity": request.quantity,
            "amount": request.amount,
            "order_status": order_status,
            "payment_status": payment_status,
            "latency_ms": latency
        }

    except psycopg.Error:
        logger.exception(
            "Order database failure order_id=%s", order_id
        )
        raise HTTPException(503, "Order database unavailable")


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
                (order_id,)
            ).fetchone()

        if not order:
            raise HTTPException(404, "Order not found")

        return order

    except psycopg.Error:
        raise HTTPException(503, "Database unavailable")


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
                (request.delay_seconds,)
            )

        logger.warning("Database fault enabled")

        return {
            "fault": "database_slowdown",
            "enabled": True,
            "delay_seconds": request.delay_seconds
        }

    except psycopg.Error:
        raise HTTPException(503, "Database unavailable")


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
            "enabled": False
        }

    except psycopg.Error:
        raise HTTPException(503, "Database unavailable")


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
        raise HTTPException(503, "Database unavailable")
