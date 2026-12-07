export interface ServiceHealth {
  status: string;
  service: string;
  database?: string;
}

export interface OrderRequest {
  customer_name: string;
  item_name: string;
  quantity: number;
  amount: number;
  simulate_payment_failure?: boolean;
}

export interface OrderRecord {
  id: string;
  customer_name: string;
  item_name: string;
  quantity: number;
  amount: number | string;
  status: string;
  payment_status?: string;
  created_at?: string;
  updated_at?: string;
  client_latency_ms?: number;
}

export interface FaultStatus {
  fault_name: string;
  enabled: boolean;
  delay_seconds: number;
}

export interface LogEntry {
  timestamp: string;
  service?: string;
  message: string;
}

export interface DiagnoseResponse {
  status: 'success' | 'insufficient_telemetry';
  diagnosis?: string;
  severity?: 'warning' | 'info' | string;
  explanation?: string;
  message?: string;
  evidence?: {
    metrics_source: string;
    logs_source: string;
    average_latency_ms: number;
    request_rate_per_second: number;
    threshold_ms: number;
    measurement_window: string;
    log_count: number;
    recent_logs: LogEntry[];
  };
  next_check?: string;
}

export interface RootCauseResponse {
  status: 'success' | 'insufficient_telemetry';
  analysis_status?: string;
  root_cause?: string | null;
  confidence?: string;
  explanation?: string;
  message?: string;
  evidence?: {
    average_latency_ms: number;
    latency_threshold_ms: number;
    measurement_window: string;
    logs_scanned: number;
    matching_logs: LogEntry[];
  };
  next_check?: string;
}

export interface EvidenceLogsResponse {
  status: string;
  source: string;
  log_count: number;
  logs: LogEntry[];
}

export interface RecoveryResponse {
  status: 'success' | 'insufficient_telemetry';
  recovery_status: 'recovered' | 'still_degraded' | 'unknown' | string;
  average_latency_ms?: number;
  latency_threshold_ms?: number;
  measurement_window?: string;
  message: string;
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  label: string;
  source: 'frontend' | 'backend';
  status: 'info' | 'warning' | 'error' | 'success';
  detail?: string;
}
