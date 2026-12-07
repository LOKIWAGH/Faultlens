import type {
  DiagnoseResponse,
  EvidenceLogsResponse,
  FaultStatus,
  OrderRecord,
  OrderRequest,
  RecoveryResponse,
  RootCauseResponse,
  ServiceHealth,
} from '../types/api';

const ORDER_BASE = import.meta.env.VITE_ORDER_SERVICE_URL || '/api/order-service';
const PAYMENT_BASE = import.meta.env.VITE_PAYMENT_SERVICE_URL || '/api/payment-service';
const ENGINE_BASE = import.meta.env.VITE_ENGINE_URL || '/api/engine';

export const OBSERVABILITY_URLS = {
  grafana:
    import.meta.env.VITE_GRAFANA_URL ||
    'http://localhost:3000/d/faultlens-incident/faultlens-incident-monitoring',
  prometheus:
    import.meta.env.VITE_PROMETHEUS_URL ||
    'http://localhost:9090/graph?g0.expr=http_requests_total&g0.tab=0',
  loki:
    import.meta.env.VITE_LOKI_URL ||
    'http://localhost:3000/explore?orgId=1&left=%7B%22datasource%22%3A%22P8E80F9AEF21F6940%22%2C%22queries%22%3A%5B%7B%22expr%22%3A%22%7Bservice_name%3D%5C%22order-service%5C%22%7D%22%7D%5D%7D',
  tempo:
    import.meta.env.VITE_TEMPO_URL ||
    'http://localhost:3000/explore?schemaVersion=1&panes=%7B%224rh%22:%7B%22datasource%22:%22P214B5B846CF3925F%22,%22queries%22:%5B%7B%22refId%22:%22A%22,%22datasource%22:%7B%22type%22:%22tempo%22,%22uid%22:%22P214B5B846CF3925F%22%7D,%22queryType%22:%22traceql%22,%22limit%22:20,%22tableType%22:%22traces%22,%22query%22:%22%7B%7D%22%7D%5D,%22range%22:%7B%22from%22:%22now-1h%22,%22to%22:%22now%22%7D%7D%7D&orgId=1',
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
      }
      throw new Error('Server returned an unexpected non-JSON response.');
    }
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      detail?: string;
      message?: string;
    };
    throw new Error(errObj.detail || errObj.message || `HTTP ${res.status}`);
  }

  if (parsed === null) {
    throw new Error('Server returned an empty response.');
  }

  return parsed as T;
}

interface RawOrderResponse {
  id?: string;
  order_id?: string;
  customer_name?: string;
  item_name?: string;
  quantity?: number;
  amount?: number | string;
  status?: string;
  order_status?: string;
  payment_status?: string;
  created_at?: string;
  updated_at?: string;
  latency_ms?: number;
}

function normalizeOrder(raw: RawOrderResponse, clientLatencyMs?: number): OrderRecord {
  const id = raw.id ?? raw.order_id ?? '';
  const status = raw.status ?? raw.order_status ?? 'UNKNOWN';
  return {
    id,
    customer_name: raw.customer_name ?? 'Customer',
    item_name: raw.item_name ?? 'Order Item',
    quantity: typeof raw.quantity === 'number' ? raw.quantity : 1,
    amount: raw.amount ?? 0,
    status,
    payment_status: raw.payment_status,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    client_latency_ms: clientLatencyMs ?? raw.latency_ms,
  };
}

export const api = {
  getOrderHealth: () => requestJson<ServiceHealth>(`${ORDER_BASE}/health`),
  getPaymentHealth: () => requestJson<ServiceHealth>(`${PAYMENT_BASE}/health`),
  getEngineHealth: () => requestJson<ServiceHealth>(`${ENGINE_BASE}/health`),
  getPrometheusCheck: () =>
    requestJson<{ status: string; query: string }>(`${ENGINE_BASE}/prometheus/check`),

  createOrder: async (payload: OrderRequest): Promise<OrderRecord> => {
    const start = performance.now();
    const raw = await requestJson<RawOrderResponse>(`${ORDER_BASE}/orders`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const client_latency_ms = Math.round(performance.now() - start);
    return normalizeOrder(raw, client_latency_ms);
  },
  getOrder: async (orderId: string): Promise<OrderRecord> => {
    const raw = await requestJson<RawOrderResponse>(`${ORDER_BASE}/orders/${orderId}`);
    return normalizeOrder(raw);
  },

  getFaultStatus: () => requestJson<FaultStatus>(`${ORDER_BASE}/fault/status`),
  enableFault: (delaySeconds: number) =>
    requestJson<{ fault: string; enabled: boolean; delay_seconds: number }>(
      `${ORDER_BASE}/fault/enable`,
      {
        method: 'POST',
        body: JSON.stringify({ delay_seconds: delaySeconds }),
      }
    ),
  disableFault: () =>
    requestJson<{ fault: string; enabled: boolean }>(`${ORDER_BASE}/fault/disable`, {
      method: 'POST',
    }),

  diagnose: () => requestJson<DiagnoseResponse>(`${ENGINE_BASE}/diagnose`),
  getRootCause: () => requestJson<RootCauseResponse>(`${ENGINE_BASE}/root-cause`),
  getEvidenceLogs: () => requestJson<EvidenceLogsResponse>(`${ENGINE_BASE}/evidence/logs`),
  verifyRecovery: () => requestJson<RecoveryResponse>(`${ENGINE_BASE}/recovery`),
};
