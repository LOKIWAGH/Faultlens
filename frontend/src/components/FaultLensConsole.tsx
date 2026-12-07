import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Terminal,
} from 'lucide-react';
import { api, OBSERVABILITY_URLS } from '../api/client';
import type {
  DiagnoseResponse,
  EvidenceLogsResponse,
  FaultStatus,
  OrderRecord,
  RecoveryResponse,
  RootCauseResponse,
  ServiceHealth,
  TimelineEvent,
} from '../types/api';

type ConsoleTab = 'overview' | 'investigate' | 'recovery';

interface Props {
  onOpenCustomerApp: () => void;
  latestOrder: OrderRecord | null;
  onOrderCreated: (order: OrderRecord) => void;
  timeline: TimelineEvent[];
  addTimelineEvent: (
    label: string,
    source: 'frontend' | 'backend',
    status: TimelineEvent['status'],
    detail?: string
  ) => void;
}

const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 10,
  padding: 20,
  boxShadow: 'var(--shadow-sm)',
};

const btnSecondary: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  color: 'var(--ink-primary)',
  border: '1px solid var(--border-strong)',
  borderRadius: 7,
  padding: '8px 13px',
  fontSize: 13,
  fontWeight: 500,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const btnPrimary: React.CSSProperties = {
  backgroundColor: 'var(--accent-cobalt)',
  color: '#ffffff',
  border: '1px solid var(--accent-cobalt)',
  borderRadius: 7,
  padding: '8px 15px',
  fontSize: 13,
  fontWeight: 600,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

export const FaultLensConsole: React.FC<Props> = ({
  onOpenCustomerApp,
  latestOrder,
  onOrderCreated,
  timeline,
  addTimelineEvent,
}) => {
  const [tab, setTab] = useState<ConsoleTab>('overview');

  // Health & Fault state
  const [orderHealth, setOrderHealth] = useState<ServiceHealth | null>(null);
  const [paymentHealth, setPaymentHealth] = useState<ServiceHealth | null>(null);
  const [engineHealth, setEngineHealth] = useState<ServiceHealth | null>(null);
  const [promConnected, setPromConnected] = useState<boolean | null>(null);
  const [faultStatus, setFaultStatus] = useState<FaultStatus | null>(null);
  const [delaySeconds, setDelaySeconds] = useState<number>(5);
  const [confirmEnable, setConfirmEnable] = useState(false);
  const [faultBusy, setFaultBusy] = useState(false);
  const [txBusy, setTxBusy] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);

  // Investigation state
  const [diagnoseData, setDiagnoseData] = useState<DiagnoseResponse | null>(null);
  const [rootCauseData, setRootCauseData] = useState<RootCauseResponse | null>(null);
  const [investigateLoading, setInvestigateLoading] = useState(false);
  const [investigateError, setInvestigateError] = useState<string | null>(null);

  // Evidence & Recovery state
  const [logsData, setLogsData] = useState<EvidenceLogsResponse | null>(null);
  const [recoveryData, setRecoveryData] = useState<RecoveryResponse | null>(null);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [affectedLatencyMs, setAffectedLatencyMs] = useState<number | null>(null);

  const refreshSystemState = useCallback(async () => {
    const [oh, ph, eh, pc, fs] = await Promise.allSettled([
      api.getOrderHealth(),
      api.getPaymentHealth(),
      api.getEngineHealth(),
      api.getPrometheusCheck(),
      api.getFaultStatus(),
    ]);

    setOrderHealth(oh.status === 'fulfilled' ? oh.value : null);
    setPaymentHealth(ph.status === 'fulfilled' ? ph.value : null);
    setEngineHealth(eh.status === 'fulfilled' ? eh.value : null);
    setPromConnected(pc.status === 'fulfilled' && pc.value.status === 'connected');
    if (fs.status === 'fulfilled') {
      setFaultStatus(fs.value);
      setDelaySeconds(fs.value.delay_seconds || 5);
    }
  }, []);

  useEffect(() => {
    refreshSystemState();
  }, [refreshSystemState]);

  const handleEnableFault = async () => {
    setFaultBusy(true);
    try {
      await api.enableFault(delaySeconds);
      addTimelineEvent(
        `Database slowdown enabled (${delaySeconds}s pg_sleep)`,
        'backend',
        'warning'
      );
      setConfirmEnable(false);
      await refreshSystemState();
    } catch (err) {
      addTimelineEvent(
        'Failed to enable fault',
        'frontend',
        'error',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setFaultBusy(false);
    }
  };

  const handleDisableFault = async () => {
    setFaultBusy(true);
    try {
      await api.disableFault();
      addTimelineEvent('Database slowdown disabled', 'backend', 'success');
      await refreshSystemState();
    } catch (err) {
      addTimelineEvent(
        'Failed to disable fault',
        'frontend',
        'error',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setFaultBusy(false);
    }
  };

  const handleRunTestTransaction = async () => {
    setTxBusy(true);
    setTxError(null);
    addTimelineEvent('Operator test transaction initiated', 'frontend', 'info');
    try {
      const order = await api.createOrder({
        customer_name: 'Operator-Check',
        item_name: 'Charred Paneer Tikka Wrap',
        quantity: 1,
        amount: 240,
      });
      onOrderCreated(order);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      setTxError(msg);
      addTimelineEvent(
        'Test transaction failed',
        'frontend',
        'error',
        msg
      );
    } finally {
      setTxBusy(false);
    }
  };

  const runInvestigation = async () => {
    setInvestigateLoading(true);
    setInvestigateError(null);
    addTimelineEvent('Diagnosis & root-cause query sent to engine', 'frontend', 'info');
    try {
      const [diag, rc] = await Promise.all([api.diagnose(), api.getRootCause()]);
      setDiagnoseData(diag);
      setRootCauseData(rc);

      const avg = diag.evidence?.average_latency_ms ?? rc.evidence?.average_latency_ms;
      if (typeof avg === 'number' && diag.diagnosis === 'elevated_latency') {
        setAffectedLatencyMs(avg);
      }

      addTimelineEvent(
        `Engine verdict: ${diag.diagnosis || diag.status}`,
        'backend',
        diag.diagnosis === 'elevated_latency' ? 'warning' : 'info',
        rc.root_cause ? `Root cause: ${rc.root_cause}` : undefined
      );
    } catch (err) {
      setInvestigateError(err instanceof Error ? err.message : 'Failed to query FaultLens Engine');
    } finally {
      setInvestigateLoading(false);
    }
  };

  const fetchLogsAndRecovery = async (withFreshTx: boolean) => {
    setRecoveryLoading(true);
    setRecoveryError(null);
    try {
      if (withFreshTx) {
        addTimelineEvent('Fresh verification transaction sent', 'frontend', 'info');
        const order = await api.createOrder({
          customer_name: 'Recovery-Verify',
          item_name: 'Monsoon Chai & Samosa Box',
          quantity: 1,
          amount: 150,
        });
        onOrderCreated(order);
      }

      const [logs, rec] = await Promise.all([api.getEvidenceLogs(), api.verifyRecovery()]);
      setLogsData(logs);
      setRecoveryData(rec);
      addTimelineEvent(
        `Recovery status: ${rec.recovery_status}`,
        'backend',
        rec.recovery_status === 'recovered' ? 'success' : 'warning',
        rec.average_latency_ms !== undefined ? `Avg latency: ${rec.average_latency_ms} ms` : undefined
      );
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Failed to retrieve evidence or recovery');
    } finally {
      setRecoveryLoading(false);
    }
  };

  const faultActive = Boolean(faultStatus?.enabled);

  return (
    <div style={{ backgroundColor: 'var(--bg-paper)', color: 'var(--ink-primary)', minHeight: 'calc(100vh - 54px)' }}>
      <div className="fl-shell">
        {/* Sub-navigation bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            borderBottom: '1px solid var(--border-subtle)',
            paddingBottom: 14,
            marginBottom: 24,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { id: 'overview', label: '1. Overview & Control', icon: Sliders },
                { id: 'investigate', label: '2. Incident Investigation', icon: Search },
                { id: 'recovery', label: '3. Evidence & Recovery', icon: ShieldCheck },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 7,
                    border: active ? '1px solid var(--accent-cobalt-border)' : '1px solid transparent',
                    backgroundColor: active ? 'var(--accent-cobalt-soft)' : 'transparent',
                    color: active ? 'var(--accent-cobalt)' : 'var(--ink-secondary)',
                    fontSize: 13,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                  }}
                >
                  <Icon size={14} /> {label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" onClick={refreshSystemState} style={btnSecondary}>
              <RefreshCw size={13} /> Refresh State
            </button>
            <a
              href={OBSERVABILITY_URLS.grafana}
              target="_blank"
              rel="noreferrer"
              style={{ ...btnSecondary, textDecoration: 'none' }}
            >
              Grafana <ExternalLink size={13} />
            </a>
          </div>
        </div>

        {/* SCREEN 1: OVERVIEW & INCIDENT CONTROL */}
        {tab === 'overview' && (
          <div className="fl-overview-grid">
            {/* Left Column: Posture + Fault Control + Transaction Runner */}
            <div style={{ display: 'grid', gap: 20 }}>
              {/* System Posture Banner */}
              <section
                style={{
                  ...panelStyle,
                  backgroundColor: faultActive ? 'var(--status-err-bg)' : 'var(--bg-surface)',
                  borderColor: faultActive ? 'var(--status-err-border)' : 'var(--border-subtle)',
                  borderLeftWidth: 4,
                  borderLeftColor: faultActive ? 'var(--status-err)' : 'var(--status-ok)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                  <div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: faultActive ? 'var(--status-err)' : 'var(--status-ok)',
                        marginBottom: 6,
                      }}
                    >
                      {faultActive ? 'Active Incident · Fault Injected' : 'System Posture · Nominal'}
                    </div>
                    <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25 }}>
                      {faultActive
                        ? `Database slowdown active (${faultStatus?.delay_seconds ?? delaySeconds}s delay)`
                        : 'All core services ready for transactions'}
                    </h1>
                    <p style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>
                      {faultActive
                        ? 'Incoming order transactions are experiencing injected PostgreSQL latency. Generate a transaction, then open Investigation.'
                        : 'Run a baseline transaction or inject a controlled database delay to demonstrate Observe → Diagnose → Resolve.'}
                    </p>
                  </div>

                  {faultActive && (
                    <button type="button" onClick={() => setTab('investigate')} style={btnPrimary}>
                      Investigate Incident <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </section>

              {/* Fault Control & Transaction Runner */}
              <div className="fl-two-col">
                {/* Deliberate Fault Control */}
                <section style={panelStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <h2 style={{ fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
                      <AlertTriangle size={15} color={faultActive ? 'var(--status-err)' : 'var(--status-warn)'} />
                      Database Fault Control
                    </h2>
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 4,
                        backgroundColor: faultActive ? 'var(--status-err-bg)' : 'var(--bg-inset)',
                        color: faultActive ? 'var(--status-err)' : 'var(--ink-secondary)',
                        border: `1px solid ${faultActive ? 'var(--status-err-border)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      {faultActive ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>

                  <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 14 }}>
                    Controls <code className="mono">database_slowdown</code> in <code className="mono">fault_config</code> via{' '}
                    <code className="mono">order-service</code>.
                  </p>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                    <label htmlFor="fault-delay" style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-secondary)' }}>
                      Delay (1–30s):
                    </label>
                    <input
                      id="fault-delay"
                      type="number"
                      min={1}
                      max={30}
                      value={delaySeconds}
                      onChange={(e) => setDelaySeconds(Math.max(1, Math.min(30, Number(e.target.value) || 5)))}
                      disabled={faultBusy || faultActive}
                      className="mono"
                      style={{
                        width: 72,
                        padding: '6px 8px',
                        borderRadius: 6,
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-paper)',
                        fontSize: 13,
                      }}
                    />
                  </div>

                  {faultActive ? (
                    <button
                      type="button"
                      onClick={handleDisableFault}
                      disabled={faultBusy}
                      style={{
                        ...btnPrimary,
                        backgroundColor: 'var(--status-ok)',
                        borderColor: 'var(--status-ok)',
                      }}
                    >
                      {faultBusy ? 'Disabling...' : 'Disable Database Fault'}
                    </button>
                  ) : confirmEnable ? (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 7,
                        backgroundColor: 'var(--status-warn-bg)',
                        border: '1px solid var(--status-warn-border)',
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--status-warn)', marginBottom: 8 }}>
                        Confirm injecting {delaySeconds}s DB delay?
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          onClick={handleEnableFault}
                          disabled={faultBusy}
                          style={{
                            ...btnPrimary,
                            backgroundColor: 'var(--status-err)',
                            borderColor: 'var(--status-err)',
                            padding: '6px 12px',
                            fontSize: 12,
                          }}
                        >
                          {faultBusy ? 'Enabling...' : 'Confirm Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEnable(false)}
                          style={{ ...btnSecondary, padding: '6px 10px', fontSize: 12 }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmEnable(true)}
                      disabled={faultBusy}
                      style={{
                        ...btnSecondary,
                        color: 'var(--status-err)',
                        borderColor: 'var(--status-err-border)',
                      }}
                    >
                      Enable {delaySeconds}s Database Fault
                    </button>
                  )}
                </section>

                {/* Transaction Runner */}
                <section style={panelStyle}>
                  <h2 style={{ fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                    <Activity size={15} color="var(--accent-cobalt)" />
                    Transaction Activity
                  </h2>
                  <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 14 }}>
                    Execute a real order &amp; payment request or switch to Monsoon Eats for the customer view.
                  </p>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                    <button type="button" onClick={handleRunTestTransaction} disabled={txBusy} style={btnPrimary}>
                      <Play size={13} /> {txBusy ? 'Running...' : 'Run Test Order'}
                    </button>
                    <button type="button" onClick={onOpenCustomerApp} style={btnSecondary}>
                      Customer App
                    </button>
                  </div>

                  {txError && (
                    <div
                      style={{
                        marginBottom: 12,
                        padding: '8px 10px',
                        borderRadius: 6,
                        backgroundColor: 'var(--status-err-bg)',
                        border: '1px solid var(--status-err-border)',
                        color: 'var(--status-err)',
                        fontSize: 12,
                      }}
                    >
                      Transaction failed: {txError}
                    </div>
                  )}

                  {latestOrder ? (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 7,
                        backgroundColor: 'var(--bg-paper)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ color: 'var(--ink-muted)', marginBottom: 4, fontWeight: 600 }}>Latest Transaction</div>
                      <div className="mono" style={{ lineHeight: 1.6 }}>
                        <div>Order: {latestOrder.id ? `${latestOrder.id.slice(0, 12)}...` : 'N/A'}</div>
                        <div>
                          Status: <strong>{latestOrder.status}</strong> · Payment:{' '}
                          <strong>{latestOrder.payment_status ?? 'N/A'}</strong>
                        </div>
                        {latestOrder.client_latency_ms !== undefined && (
                          <div>Observed Latency: {latestOrder.client_latency_ms} ms</div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>No transactions run in this session yet.</div>
                  )}
                </section>
              </div>
            </div>

            {/* Right Rail: Service Health Ledger + Incident Timeline */}
            <aside style={{ display: 'grid', gap: 20 }}>
              {/* Service Health Ledger */}
              <section style={panelStyle}>
                <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Service Health Ledger</h2>
                <div style={{ display: 'grid', gap: 1 }}>
                  {[
                    {
                      name: 'Order Service',
                      ok: orderHealth?.status === 'ok',
                      meta: orderHealth?.database ? `DB ${orderHealth.database}` : 'Port 8001',
                    },
                    {
                      name: 'Payment Service',
                      ok: paymentHealth?.status === 'ok',
                      meta: paymentHealth?.database ? `DB ${paymentHealth.database}` : 'Port 8002',
                    },
                    {
                      name: 'FaultLens Engine',
                      ok: engineHealth?.status === 'ok',
                      meta: 'Port 8003',
                    },
                    {
                      name: 'Prometheus',
                      ok: Boolean(promConnected),
                      meta: promConnected ? 'Connected' : 'Unreachable',
                    },
                  ].map((row) => (
                    <div
                      key={row.name}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 0',
                        borderBottom: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{row.name}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {row.meta}
                        </div>
                      </div>
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 999,
                          backgroundColor: row.ok ? 'var(--status-ok-bg)' : 'var(--status-err-bg)',
                          color: row.ok ? 'var(--status-ok)' : 'var(--status-err)',
                          border: `1px solid ${row.ok ? 'var(--status-ok-border)' : 'var(--status-err-border)'}`,
                        }}
                      >
                        {row.ok ? 'HEALTHY' : 'OFFLINE'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Incident Timeline */}
              <section style={panelStyle}>
                <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Incident Timeline</h2>
                {timeline.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                    Events appear here as you run transactions, toggle faults, and verify recovery.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 10, maxHeight: 320, overflowY: 'auto' }}>
                    {timeline.slice(0, 14).map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          paddingLeft: 12,
                          borderLeft: `2px solid ${
                            ev.status === 'error'
                              ? 'var(--status-err)'
                              : ev.status === 'warning'
                              ? 'var(--status-warn)'
                              : ev.status === 'success'
                              ? 'var(--status-ok)'
                              : 'var(--border-strong)'
                          }`,
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontWeight: 600 }}>{ev.label}</span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', flexShrink: 0 }}>
                            {ev.timestamp}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <span
                            className="mono"
                            style={{
                              fontSize: 10,
                              padding: '1px 5px',
                              borderRadius: 3,
                              backgroundColor: ev.source === 'backend' ? 'var(--accent-cobalt-soft)' : 'var(--bg-inset)',
                              color: ev.source === 'backend' ? 'var(--accent-cobalt)' : 'var(--ink-muted)',
                            }}
                          >
                            {ev.source.toUpperCase()}
                          </span>
                          {ev.detail && <span style={{ color: 'var(--ink-secondary)' }}>{ev.detail}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}

        {/* SCREEN 2: INCIDENT INVESTIGATION */}
        {tab === 'investigate' && (
          <div style={{ display: 'grid', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>Incident Investigation</h1>
                <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>
                  Live telemetry diagnosis from <code className="mono">GET /diagnose</code> and{' '}
                  <code className="mono">GET /root-cause</code>.
                </p>
              </div>
              <button type="button" onClick={runInvestigation} disabled={investigateLoading} style={btnPrimary}>
                <Search size={14} /> {investigateLoading ? 'Analyzing Telemetry...' : 'Run Diagnosis & Root Cause'}
              </button>
            </div>

            {investigateError && (
              <div
                style={{
                  ...panelStyle,
                  backgroundColor: 'var(--status-err-bg)',
                  borderColor: 'var(--status-err-border)',
                  color: 'var(--status-err)',
                  fontSize: 13,
                }}
              >
                {investigateError}
              </div>
            )}

            {!diagnoseData && !investigateLoading && (
              <div style={{ ...panelStyle, color: 'var(--ink-secondary)', fontSize: 14 }}>
                Click <strong>Run Diagnosis &amp; Root Cause</strong> to query Prometheus latency metrics and Loki logs.
              </div>
            )}

            {diagnoseData && (
              <>
                {/* Prominent Diagnosis Verdict */}
                <section
                  style={{
                    ...panelStyle,
                    borderLeftWidth: 4,
                    borderLeftColor:
                      diagnoseData.diagnosis === 'elevated_latency'
                        ? 'var(--status-warn)'
                        : diagnoseData.status === 'insufficient_telemetry'
                        ? 'var(--border-strong)'
                        : 'var(--status-ok)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                      Primary Diagnosis Verdict
                    </span>
                    {diagnoseData.severity && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 4,
                          backgroundColor:
                            diagnoseData.severity === 'warning' ? 'var(--status-warn-bg)' : 'var(--bg-inset)',
                          color: diagnoseData.severity === 'warning' ? 'var(--status-warn)' : 'var(--ink-secondary)',
                        }}
                      >
                        SEVERITY: {diagnoseData.severity.toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', marginTop: 6 }}>
                    {diagnoseData.diagnosis || diagnoseData.status}
                  </div>
                  <p style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>
                    {diagnoseData.explanation || diagnoseData.message}
                  </p>

                  {diagnoseData.evidence && (
                    <div
                      className="mono"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 24,
                        marginTop: 16,
                        paddingTop: 14,
                        borderTop: '1px solid var(--border-subtle)',
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <span style={{ color: 'var(--ink-muted)' }}>Avg Latency: </span>
                        <strong>{diagnoseData.evidence.average_latency_ms} ms</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--ink-muted)' }}>Threshold: </span>
                        <strong>{diagnoseData.evidence.threshold_ms} ms</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--ink-muted)' }}>Req Rate: </span>
                        <strong>{diagnoseData.evidence.request_rate_per_second}/s</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--ink-muted)' }}>Window: </span>
                        <strong>{diagnoseData.evidence.measurement_window}</strong>
                      </div>
                    </div>
                  )}

                  {diagnoseData.next_check && (
                    <div
                      style={{
                        marginTop: 14,
                        padding: '10px 12px',
                        borderRadius: 6,
                        backgroundColor: 'var(--bg-paper)',
                        fontSize: 13,
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      <strong>Recommended next check:</strong> {diagnoseData.next_check}
                    </div>
                  )}
                </section>

                {/* Root-Cause Evidence */}
                {rootCauseData && (
                  <section style={panelStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                        Root-Cause Analysis
                      </span>
                      {rootCauseData.confidence && (
                        <span
                          className="mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 4,
                            backgroundColor: 'var(--accent-cobalt-soft)',
                            color: 'var(--accent-cobalt)',
                          }}
                        >
                          CONFIDENCE: {rootCauseData.confidence.toUpperCase()}
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
                      {rootCauseData.root_cause || rootCauseData.analysis_status || rootCauseData.status}
                    </div>
                    <p style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>
                      {rootCauseData.explanation || rootCauseData.message}
                    </p>

                    {rootCauseData.evidence && (
                      <div style={{ marginTop: 16 }}>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 8 }}>
                          Scanned {rootCauseData.evidence.logs_scanned} logs ·{' '}
                          {rootCauseData.evidence.matching_logs.length} matching evidence entries
                        </div>
                        {rootCauseData.evidence.matching_logs.length > 0 && (
                          <div style={{ display: 'grid', gap: 6 }}>
                            {rootCauseData.evidence.matching_logs.map((entry, idx) => (
                              <div
                                key={idx}
                                className="mono"
                                style={{
                                  fontSize: 12,
                                  padding: '8px 12px',
                                  borderRadius: 6,
                                  backgroundColor: 'var(--bg-paper)',
                                  border: '1px solid var(--border-subtle)',
                                  overflowX: 'auto',
                                }}
                              >
                                {entry.message}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* SCREEN 3: EVIDENCE & RECOVERY */}
        {tab === 'recovery' && (
          <div style={{ display: 'grid', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>Evidence &amp; Recovery</h1>
                <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>
                  Inspect Loki logs and verify recovery via <code className="mono">GET /recovery</code>.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => fetchLogsAndRecovery(false)} disabled={recoveryLoading} style={btnSecondary}>
                  <FileText size={14} /> Fetch Logs &amp; Status
                </button>
                <button type="button" onClick={() => fetchLogsAndRecovery(true)} disabled={recoveryLoading} style={btnPrimary}>
                  <CheckCircle2 size={14} /> {recoveryLoading ? 'Verifying...' : 'Run Fresh Tx & Verify Recovery'}
                </button>
              </div>
            </div>

            {recoveryError && (
              <div
                style={{
                  ...panelStyle,
                  backgroundColor: 'var(--status-err-bg)',
                  borderColor: 'var(--status-err-border)',
                  color: 'var(--status-err)',
                  fontSize: 13,
                }}
              >
                {recoveryError}
              </div>
            )}

            {/* Recovery Verification Verdict */}
            {recoveryData && (
              <section
                style={{
                  ...panelStyle,
                  borderLeftWidth: 4,
                  borderLeftColor:
                    recoveryData.recovery_status === 'recovered'
                      ? 'var(--status-ok)'
                      : recoveryData.recovery_status === 'still_degraded'
                      ? 'var(--status-err)'
                      : 'var(--border-strong)',
                }}
              >
                <div className="mono" style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                  Recovery Verification Result
                </div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
                  {(recoveryData.recovery_status || 'unknown').toUpperCase()}
                </div>
                <p style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>{recoveryData.message}</p>

                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 24,
                    marginTop: 14,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-subtle)',
                    fontSize: 13,
                  }}
                >
                  {recoveryData.average_latency_ms !== undefined && (
                    <div>
                      <span style={{ color: 'var(--ink-muted)' }}>Current Avg Latency: </span>
                      <strong>{recoveryData.average_latency_ms} ms</strong>
                    </div>
                  )}
                  {recoveryData.latency_threshold_ms !== undefined && (
                    <div>
                      <span style={{ color: 'var(--ink-muted)' }}>Threshold: </span>
                      <strong>{recoveryData.latency_threshold_ms} ms</strong>
                    </div>
                  )}
                  {affectedLatencyMs !== null && (
                    <div>
                      <span style={{ color: 'var(--ink-muted)' }}>Affected State Latency: </span>
                      <strong>{affectedLatencyMs} ms</strong>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* External Observability Links */}
            <section style={panelStyle}>
              <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>Observability Stack</h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {[
                  { label: 'Grafana Dashboards', url: OBSERVABILITY_URLS.grafana },
                  { label: 'Prometheus Metrics', url: OBSERVABILITY_URLS.prometheus },
                  { label: 'Loki Logs', url: OBSERVABILITY_URLS.loki },
                  { label: 'Tempo Traces', url: OBSERVABILITY_URLS.tempo },
                ].map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ ...btnSecondary, textDecoration: 'none' }}
                  >
                    {link.label} <ExternalLink size={12} />
                  </a>
                ))}
              </div>
            </section>

            {/* Structured Log Viewer */}
            {logsData && (
              <section style={panelStyle}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <Terminal size={15} color="var(--accent-cobalt)" />
                  <h2 style={{ fontSize: 14, fontWeight: 600 }}>
                    Order Service Logs ({logsData.log_count} from {logsData.source})
                  </h2>
                </div>
                {logsData.logs.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No logs returned from Loki.</div>
                ) : (
                  <div
                    style={{
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      overflow: 'hidden',
                      maxHeight: 340,
                      overflowY: 'auto',
                    }}
                  >
                    {logsData.logs.map((entry, idx) => (
                      <div
                        key={idx}
                        className="mono"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '120px minmax(0, 1fr)',
                          gap: 12,
                          padding: '9px 12px',
                          fontSize: 12,
                          lineHeight: 1.5,
                          backgroundColor: idx % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-paper)',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <span style={{ color: 'var(--accent-cobalt)', fontWeight: 500 }}>
                          {entry.service || 'order-service'}
                        </span>
                        <span style={{ wordBreak: 'break-word' }}>{entry.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
