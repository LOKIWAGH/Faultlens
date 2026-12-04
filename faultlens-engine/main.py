
import os
import math
import time

import httpx
from fastapi import FastAPI, HTTPException
app = FastAPI(
    title="FaultLens Engine",
    telemetry={
        "tracing": False,
        "metrics": False,
        "logs": False
    }
)

PROMETHEUS_URL = os.getenv(
    "PROMETHEUS_URL",
    "http://localhost:9090"
)
LOKI_URL = os.getenv(
    "LOKI_URL",
    "http://localhost:3100"
)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "faultlens-engine"
    }


@app.get("/prometheus/check")
async def prometheus_check():
    query = "up"

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{PROMETHEUS_URL}/api/v1/query",
                params={"query": query}
            )

        response.raise_for_status()
        data = response.json()

        if data.get("status") != "success":
            raise HTTPException(
                status_code=502,
                detail="Prometheus query failed"
            )

        return {
            "status": "connected",
            "query": query,
            "results": data["data"]["result"]
        }

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Cannot connect to Prometheus"
        )



@app.get("/diagnose")
async def diagnose():
    # Prometheus: recent 5-minute average latency
    latency_query = (
        "sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_sum"
        "[5m]))"
        " / "
        "sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_count"
        "[5m]))"
    )

    # Prometheus: request rate over the last 5 minutes
    request_rate_query = (
        "sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_count"
        "[5m]))"
    )

    # Loki: recent Order Service logs from last 1 hour
    end_time = int(time.time())
    start_time = end_time - 3600

    log_query = '{service_name="order-service"}'

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:

            # Fetch recent latency
            latency_response = await client.get(
                f"{PROMETHEUS_URL}/api/v1/query",
                params={"query": latency_query}
            )

            # Fetch request rate
            rate_response = await client.get(
                f"{PROMETHEUS_URL}/api/v1/query",
                params={"query": request_rate_query}
            )

            # Fetch recent application logs
            log_response = await client.get(
                f"{LOKI_URL}/loki/api/v1/query_range",
                params={
                    "query": log_query,
                    "start": start_time,
                    "end": end_time,
                    "limit": 10,
                    "direction": "BACKWARD"
                }
            )

        latency_response.raise_for_status()
        rate_response.raise_for_status()
        log_response.raise_for_status()

        latency_data = latency_response.json()
        rate_data = rate_response.json()
        log_data = log_response.json()

        if (
            latency_data.get("status") != "success"
            or rate_data.get("status") != "success"
            or log_data.get("status") != "success"
        ):
            raise HTTPException(
                status_code=502,
                detail="Telemetry query failed"
            )

        # Process Prometheus results
        latency_results = latency_data["data"]["result"]
        rate_results = rate_data["data"]["result"]

        if not latency_results:
            return {
                "status": "insufficient_telemetry",
                "message": (
                    "No recent latency observations found "
                    "in the last 5 minutes."
                )
            }

        latency_value = latency_results[0]["value"][1]

        if latency_value in ("NaN", "+Inf", "-Inf"):
            return {
                "status": "insufficient_telemetry",
                "message": "Recent latency metric is not valid."
            }

        average_latency_ms = float(latency_value)

        request_rate = (
            float(rate_results[0]["value"][1])
            if rate_results
            else 0.0
        )

        if not math.isfinite(average_latency_ms):
            return {
                "status": "insufficient_telemetry",
                "message": "Recent average latency is not finite."
            }

        if not math.isfinite(request_rate) or request_rate < 0:
            request_rate = 0.0

        # Process Loki logs
        log_entries = []

        for stream in log_data.get("data", {}).get("result", []):
            labels = stream.get("stream", {})

            for timestamp, message in stream.get("values", []):
                log_entries.append({
                    "timestamp": timestamp,
                    "service": labels.get("service_name"),
                    "message": message
                })

        # Initial latency threshold
        threshold_ms = 250.0

        if average_latency_ms > threshold_ms:
            diagnosis = "elevated_latency"
            severity = "warning"
            explanation = (
                "Recent average request latency is above "
                "the configured threshold."
            )
            next_check = (
                "Inspect database latency, database error logs, "
                "and traces to investigate the cause."
            )
        else:
            diagnosis = "latency_normal"
            severity = "info"
            explanation = (
                "Recent average request latency is within "
                "the configured threshold."
            )
            next_check = (
                "Continue monitoring latency and check logs "
                "if an incident is reported."
            )

        return {
            "status": "success",
            "diagnosis": diagnosis,
            "severity": severity,
            "explanation": explanation,
            "evidence": {
                "metrics_source": "Prometheus",
                "logs_source": "Loki",
                "average_latency_ms": round(
                    average_latency_ms, 2
                ),
                "request_rate_per_second": round(
                    request_rate, 2
                ),
                "threshold_ms": threshold_ms,
                "measurement_window": "Last 5 minutes",
                "log_count": len(log_entries),
                "recent_logs": log_entries
            },
            "next_check": next_check
        }

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail=(
                "Cannot connect to Prometheus or Loki. "
                "Check that telemetry services are running."
            )
        )

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Prometheus or Loki returned an HTTP error."
        )



@app.get("/evidence/logs")
async def get_log_evidence():
    query = '{service_name="order-service"}'

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{LOKI_URL}/loki/api/v1/query_range",
                params={
                    "query": query,
                    "limit": 10,
                    "direction": "BACKWARD"
                }
            )

        response.raise_for_status()
        data = response.json()

        if data.get("status") != "success":
            raise HTTPException(
                status_code=502,
                detail="Loki query failed"
            )

        entries = []

        for stream in data.get("data", {}).get("result", []):
            labels = stream.get("stream", {})

            for timestamp, message in stream.get("values", []):
                entries.append({
                    "timestamp": timestamp,
                    "service": labels.get("service_name"),
                    "message": message
                })

        return {
            "status": "success",
            "source": "Loki",
            "log_count": len(entries),
            "logs": entries
        }

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Cannot connect to Loki"
        )

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Loki returned an HTTP error"
        )

import re
import time



@app.get("/root-cause")
async def root_cause_analysis():
    # Recent 5-minute average latency
    latency_query = (
        "sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_sum"
        "[5m])) / sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_count"
        "[5m]))"
    )

    end_time = int(time.time())
    start_time = end_time - 300  # Last 5 minutes

    log_query = '{service_name="order-service"}'

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            metric_response = await client.get(
                f"{PROMETHEUS_URL}/api/v1/query",
                params={"query": latency_query}
            )

            log_response = await client.get(
                f"{LOKI_URL}/loki/api/v1/query_range",
                params={
                    "query": log_query,
                    "start": start_time,
                    "end": end_time,
                    "limit": 100,
                    "direction": "BACKWARD"
                }
            )

        metric_response.raise_for_status()
        log_response.raise_for_status()

        metric_data = metric_response.json()
        log_data = log_response.json()

        if (
            metric_data.get("status") != "success"
            or log_data.get("status") != "success"
        ):
            raise HTTPException(
                status_code=502,
                detail="Telemetry query failed"
            )

        metric_results = metric_data["data"]["result"]

        if not metric_results:
            return {
                "status": "insufficient_telemetry",
                "analysis_status": "insufficient_evidence",
                "root_cause": None,
                "confidence": "none",
                "message": (
                    "No recent latency observations found "
                    "in the last 5 minutes."
                )
            }

        average_latency_ms = float(
            metric_results[0]["value"][1]
        )

        if not math.isfinite(average_latency_ms):
            return {
                "status": "insufficient_telemetry",
                "analysis_status": "insufficient_evidence",
                "root_cause": None,
                "confidence": "none",
                "message": "Latency value is invalid."
            }

        # Collect recent logs from Loki
        logs = []

        for stream in log_data.get("data", {}).get("result", []):
            labels = stream.get("stream", {})

            for timestamp, message in stream.get("values", []):
                logs.append({
                    "timestamp": timestamp,
                    "service": labels.get("service_name"),
                    "message": message
                })

        # Root-cause evidence rules
        rules = [
            {
                "cause": "database_fault_injection",
                "description": (
                    "A controlled database fault or slowdown "
                    "was recorded in recent application logs."
                ),
                "pattern": (
                    r"(?i)(database fault enabled|"
                    r"database slowdown active)"
                )
            },
            {
                "cause": "database_timeout_or_error",
                "description": (
                    "Database-related timeout or error "
                    "was found in application logs."
                ),
                "pattern": (
                    r"(?i)(database|postgres|postgresql|sql|db)"
                    r".*(timeout|timed out|error|failed|slow)"
                    r"|"
                    r"(timeout|timed out|error|failed|slow)"
                    r".*(database|postgres|postgresql|sql|db)"
                )
            },
            {
                "cause": "connection_pool_issue",
                "description": (
                    "Connection pool exhaustion or "
                    "connection timeout pattern was found."
                ),
                "pattern": (
                    r"(?i)(pool|connection)"
                    r".*(exhaust|timeout|timed out|"
                    r"refused|limit)"
                )
            },
            {
                "cause": "payment_service_error",
                "description": (
                    "Payment-related failure pattern "
                    "was found in logs."
                ),
                "pattern": (
                    r"(?i)payment.*"
                    r"(error|failed|timeout|exception)"
                )
            },
            {
                "cause": "application_exception",
                "description": (
                    "Application exception or server error "
                    "pattern was found in logs."
                ),
                "pattern": (
                    r"(?i)(exception|traceback|"
                    r"internal server error)"
                )
            }
        ]

        matched_rule = None
        matched_logs = []

        for rule in rules:
            current_matches = []

            for log in logs:
                if re.search(rule["pattern"], log["message"]):
                    current_matches.append(log)

            if current_matches:
                matched_rule = rule
                matched_logs = current_matches
                break

        threshold_ms = 250.0
        latency_is_high = average_latency_ms > threshold_ms

        if matched_rule and latency_is_high:
            analysis_status = "probable_root_cause_found"
            root_cause = matched_rule["cause"]
            confidence = "medium"
            explanation = matched_rule["description"]

        elif matched_rule:
            analysis_status = "error_evidence_found"
            root_cause = matched_rule["cause"]
            confidence = "low"
            explanation = (
                "A matching error or fault log was found, "
                "but elevated latency is not currently detected."
            )

        elif latency_is_high:
            analysis_status = "insufficient_evidence"
            root_cause = None
            confidence = "none"
            explanation = (
                "Latency is elevated, but recent logs do not "
                "contain a matching root-cause evidence pattern."
            )

        else:
            analysis_status = "no_issue_detected"
            root_cause = None
            confidence = "none"
            explanation = (
                "Latency is within the configured threshold "
                "and no matching error pattern was found."
            )

        return {
            "status": "success",
            "analysis_status": analysis_status,
            "root_cause": root_cause,
            "confidence": confidence,
            "explanation": explanation,
            "evidence": {
                "average_latency_ms": round(
                    average_latency_ms, 2
                ),
                "latency_threshold_ms": threshold_ms,
                "measurement_window": "Last 5 minutes",
                "logs_scanned": len(logs),
                "matching_logs": matched_logs[:10]
            },
            "next_check": (
                "Inspect database query duration and traces "
                "to confirm the suspected cause."
                if root_cause in (
                    "database_fault_injection",
                    "database_timeout_or_error"
                )
                else
                "Inspect application traces and service logs "
                "to locate the slow operation."
            )
        }

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Cannot connect to Prometheus or Loki."
        )

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Prometheus or Loki returned an HTTP error."
        )




@app.get("/recovery")
async def recovery_verification():
    latency_query = (
        "sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_sum"
        "[5m])) / sum(rate("
        "faultlens_test_request_duration_ms_milliseconds_count"
        "[5m]))"
    )

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{PROMETHEUS_URL}/api/v1/query",
                params={"query": latency_query}
            )

        response.raise_for_status()
        data = response.json()

        if data.get("status") != "success":
            raise HTTPException(
                status_code=502,
                detail="Prometheus query failed."
            )

        results = data.get("data", {}).get("result", [])

        if not results:
            return {
                "status": "insufficient_telemetry",
                "recovery_status": "unknown",
                "message": (
                    "No recent latency samples available "
                    "to verify recovery."
                )
            }

        average_latency_ms = float(results[0]["value"][1])

        if not math.isfinite(average_latency_ms):
            return {
                "status": "insufficient_telemetry",
                "recovery_status": "unknown",
                "message": "Latency value is invalid."
            }

        threshold_ms = 250.0

        if average_latency_ms <= threshold_ms:
            recovery_status = "recovered"
            message = (
                "Recent average latency is within the "
                "configured threshold."
            )
        else:
            recovery_status = "still_degraded"
            message = (
                "Recent average latency is above the "
                "configured threshold."
            )

        return {
            "status": "success",
            "recovery_status": recovery_status,
            "average_latency_ms": round(
                average_latency_ms, 2
            ),
            "latency_threshold_ms": threshold_ms,
            "measurement_window": "Last 5 minutes",
            "message": message
        }

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Cannot connect to Prometheus."
        )

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Prometheus returned an HTTP error."
        )



if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8003)