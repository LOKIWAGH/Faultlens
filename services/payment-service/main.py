
import os
import logging
from uuid import UUID, uuid4
from decimal import Decimal
from pathlib import Path

import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

DATABASE_URL = os.environ["DATABASE_URL"]

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("payment-service")

app = FastAPI(title="Payment Service")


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
