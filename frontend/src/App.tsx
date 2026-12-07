import { useCallback, useState } from 'react';
import { ShieldAlert, Utensils } from 'lucide-react';
import { CustomerApp } from './components/CustomerApp';
import { FaultLensConsole } from './components/FaultLensConsole';
import type { OrderRecord, TimelineEvent } from './types/api';

type Mode = 'console' | 'customer';

export function App() {
  const [mode, setMode] = useState<Mode>('console');
  const [latestOrder, setLatestOrder] = useState<OrderRecord | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);

  const addTimelineEvent = useCallback(
    (
      label: string,
      source: 'frontend' | 'backend',
      status: TimelineEvent['status'],
      detail?: string
    ) => {
      const now = new Date().toLocaleTimeString();
      setTimeline((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: now,
          label,
          source,
          status,
          detail,
        },
        ...prev,
      ]);
    },
    []
  );

  const handleOrderCreated = useCallback(
    (order: OrderRecord) => {
      setLatestOrder(order);
      const shortId = order.id ? order.id.slice(0, 8) : 'unknown';
      addTimelineEvent(
        `Order ${shortId} (${order.status || 'UNKNOWN'})`,
        'backend',
        order.client_latency_ms && order.client_latency_ms > 1000 ? 'warning' : 'success',
        `Payment: ${order.payment_status ?? 'N/A'} · ${order.client_latency_ms ?? '—'} ms`
      );
    },
    [addTimelineEvent]
  );

  return (
    <div>
      {/* Top Product Switcher */}
      <nav
        style={{
          height: 54,
          backgroundColor: '#ffffff',
          borderBottom: '1px solid var(--border-subtle)',
          padding: '0 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: '-0.02em', color: 'var(--ink-primary)' }}>
            FaultLens
          </span>
          <span
            style={{
              fontSize: 12,
              color: 'var(--ink-muted)',
              paddingLeft: 12,
              borderLeft: '1px solid var(--border-subtle)',
            }}
          >
            Monsoon Meltdown: Observe, Diagnose, Resolve
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => setMode('console')}
            style={{
              padding: '6px 12px',
              borderRadius: 7,
              border: mode === 'console' ? '1px solid var(--accent-cobalt-border)' : '1px solid var(--border-subtle)',
              backgroundColor: mode === 'console' ? 'var(--accent-cobalt-soft)' : 'var(--bg-paper)',
              color: mode === 'console' ? 'var(--accent-cobalt)' : 'var(--ink-secondary)',
              fontSize: 12,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ShieldAlert size={13} /> FaultLens Console
          </button>
          <button
            type="button"
            onClick={() => setMode('customer')}
            style={{
              padding: '6px 12px',
              borderRadius: 7,
              border: mode === 'customer' ? '1px solid #fed7aa' : '1px solid var(--border-subtle)',
              backgroundColor: mode === 'customer' ? 'var(--me-accent-soft)' : 'var(--bg-paper)',
              color: mode === 'customer' ? 'var(--me-accent)' : 'var(--ink-secondary)',
              fontSize: 12,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Utensils size={13} /> Monsoon Eats
          </button>
        </div>
      </nav>

      {mode === 'console' ? (
        <FaultLensConsole
          onOpenCustomerApp={() => setMode('customer')}
          latestOrder={latestOrder}
          onOrderCreated={handleOrderCreated}
          timeline={timeline}
          addTimelineEvent={addTimelineEvent}
        />
      ) : (
        <CustomerApp onOrderCreated={handleOrderCreated} />
      )}
    </div>
  );
}

export default App;
