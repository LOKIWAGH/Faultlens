import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Utensils,
} from 'lucide-react';
import { api } from '../api/client';
import type { OrderRecord } from '../types/api';

interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  prepTime: string;
  tag: string;
  image: string;
}

const MENU_ITEMS: MenuItem[] = [
  {
    id: 'paneer-wrap',
    name: 'Charred Paneer Tikka Wrap',
    description: 'Smoked cottage cheese, garden mint chutney, crisp onions in roomali bread.',
    price: 240,
    prepTime: '10–15 min',
    tag: 'House Favorite',
    image: '/images/paneer-wrap.jpg',
  },
  {
    id: 'masala-dosa',
    name: 'Crispy Masala Dosa & Filter Coffee',
    description: 'Golden crepe with spiced potato, coconut chutney, sambar, and hot filter coffee.',
    price: 210,
    prepTime: '12–15 min',
    tag: 'South Indian',
    image: '/images/masala-dosa.jpg',
  },
  {
    id: 'chai-samosa',
    name: 'Monsoon Chai & Samosa Box',
    description: 'Two flaky Punjabi samosas with tamarind & mint chutneys and ginger chai.',
    price: 150,
    prepTime: '8–10 min',
    tag: 'Rainy Day',
    image: '/images/chai-samosa.jpg',
  },
];

interface Props {
  onOrderCreated?: (order: OrderRecord) => void;
}

export const CustomerApp: React.FC<Props> = ({ onOrderCreated }) => {
  const [selectedItem, setSelectedItem] = useState<MenuItem>(MENU_ITEMS[0]);
  const [quantity, setQuantity] = useState<number>(1);
  const [customerName, setCustomerName] = useState<string>('Aarav');
  const [submitting, setSubmitting] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestOrder, setLatestOrder] = useState<OrderRecord | null>(null);
  const [history, setHistory] = useState<OrderRecord[]>(() => {
    try {
      const saved = localStorage.getItem('faultlens_customer_orders');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('faultlens_customer_orders', JSON.stringify(history.slice(0, 10)));
    } catch {
      // ignore storage errors
    }
  }, [history]);

  const totalAmount = selectedItem.price * quantity;

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) return;

    setSubmitting(true);
    setSlowNotice(false);
    setError(null);

    const slowTimer = window.setTimeout(() => {
      setSlowNotice(true);
    }, 1500);

    try {
      const order = await api.createOrder({
        customer_name: customerName.trim(),
        item_name: selectedItem.name,
        quantity,
        amount: totalAmount,
      });
      setLatestOrder(order);
      setHistory((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      onOrderCreated?.(order);
    } catch (err) {
      setError(
        err instanceof Error
          ? `We couldn't complete your order right now (${err.message}). Please try again.`
          : 'We could not complete your order right now. Please try again.'
      );
    } finally {
      window.clearTimeout(slowTimer);
      setSubmitting(false);
      setSlowNotice(false);
    }
  };

  const refreshOrder = async (orderId: string) => {
    setRefreshingId(orderId);
    try {
      const updated = await api.getOrder(orderId);
      setHistory((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...updated } : o)));
      if (latestOrder?.id === orderId) {
        setLatestOrder((prev) => (prev ? { ...prev, ...updated } : updated));
      }
    } catch {
      // preserve existing state on lookup error
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div style={{ backgroundColor: 'var(--me-bg)', color: 'var(--me-ink)', minHeight: 'calc(100vh - 54px)' }}>
      {/* Editorial Brand Header */}
      <header
        style={{
          backgroundColor: 'var(--me-surface)',
          borderBottom: '1px solid var(--me-border)',
          padding: '18px 24px',
        }}
      >
        <div
          style={{
            maxWidth: 1160,
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                backgroundColor: 'var(--me-accent-soft)',
                color: 'var(--me-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid #fed7aa',
              }}
            >
              <Utensils size={19} />
            </div>
            <div>
              <div className="serif" style={{ fontWeight: 700, fontSize: 21, letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                Monsoon Eats
              </div>
              <div style={{ fontSize: 12, color: 'var(--me-muted)', marginTop: 2 }}>
                Kitchen-fresh comfort food, delivered warm
              </div>
            </div>
          </div>

          <div
            style={{
              fontSize: 13,
              color: 'var(--me-muted)',
              backgroundColor: 'var(--me-inset)',
              padding: '6px 12px',
              borderRadius: 999,
              border: '1px solid var(--me-border)',
            }}
          >
            {history.length} {history.length === 1 ? 'order placed' : 'orders placed'}
          </div>
        </div>
      </header>

      <main className="me-grid">
        {/* Left: Editorial Menu & Order History */}
        <section>
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--me-accent)' }}>
              Today&apos;s Kitchen Menu
            </div>
            <h1 className="serif" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em', marginTop: 2 }}>
              Select your meal
            </h1>
          </div>

          <div className="me-menu-grid">
            {MENU_ITEMS.map((item) => {
              const isSelected = selectedItem.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedItem(item);
                    setQuantity(1);
                  }}
                  style={{
                    textAlign: 'left',
                    backgroundColor: 'var(--me-surface)',
                    border: isSelected ? '2px solid var(--me-accent)' : '1px solid var(--me-border)',
                    borderRadius: 14,
                    overflow: 'hidden',
                    boxShadow: isSelected ? '0 8px 20px rgba(194, 65, 12, 0.10)' : 'var(--shadow-sm)',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <div style={{ position: 'relative', width: '100%', height: 158, backgroundColor: 'var(--me-inset)' }}>
                    <img
                      src={item.image}
                      alt={item.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                    <span
                      style={{
                        position: 'absolute',
                        top: 10,
                        left: 10,
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '3px 9px',
                        borderRadius: 999,
                        backgroundColor: 'rgba(255, 255, 255, 0.94)',
                        color: 'var(--me-ink)',
                        border: '1px solid var(--me-border)',
                      }}
                    >
                      {item.tag}
                    </span>
                  </div>

                  <div style={{ padding: '14px 16px 16px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <h3 style={{ fontWeight: 600, fontSize: 15, color: 'var(--me-ink)' }}>{item.name}</h3>
                        <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--me-ink)', flexShrink: 0 }}>
                          ₹{item.price}
                        </span>
                      </div>
                      <p style={{ fontSize: 13, color: 'var(--me-muted)', marginTop: 6, lineHeight: 1.45 }}>
                        {item.description}
                      </p>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: 14,
                        paddingTop: 10,
                        borderTop: '1px solid var(--me-border)',
                        fontSize: 12,
                      }}
                    >
                      <span style={{ color: 'var(--me-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={12} /> {item.prepTime}
                      </span>
                      <span
                        style={{
                          fontWeight: 600,
                          color: isSelected ? 'var(--me-accent)' : 'var(--me-muted)',
                        }}
                      >
                        {isSelected ? 'In Cart ✓' : 'Select Dish'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Order History */}
          {history.length > 0 && (
            <div style={{ marginTop: 36 }}>
              <h2 className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>
                Your Recent Orders
              </h2>
              <div style={{ display: 'grid', gap: 10 }}>
                {history.map((order) => (
                  <div
                    key={order.id}
                    style={{
                      backgroundColor: 'var(--me-surface)',
                      border: '1px solid var(--me-border)',
                      borderRadius: 12,
                      padding: '13px 16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {order.quantity}× {order.item_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--me-muted)', marginTop: 2 }}>
                        {order.customer_name} · ₹{order.amount}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ textAlign: 'right', fontSize: 12 }}>
                        <div>
                          Order: <strong>{order.status}</strong>
                        </div>
                        {order.payment_status && (
                          <div style={{ color: 'var(--me-muted)' }}>Payment: {order.payment_status}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => refreshOrder(order.id)}
                        disabled={refreshingId === order.id}
                        title="Refresh order status"
                        style={{
                          border: '1px solid var(--me-border)',
                          background: 'var(--me-bg)',
                          borderRadius: 8,
                          padding: 7,
                          color: 'var(--me-muted)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <RefreshCw size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Cart & Checkout */}
        <aside
          style={{
            backgroundColor: 'var(--me-surface)',
            border: '1px solid var(--me-border)',
            borderRadius: 16,
            padding: 22,
            boxShadow: 'var(--shadow-md)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <ShoppingBag size={18} color="var(--me-accent)" />
            <h2 className="serif" style={{ fontSize: 19, fontWeight: 600 }}>
              Order Summary
            </h2>
          </div>

          <div
            style={{
              padding: '12px 14px',
              backgroundColor: 'var(--me-bg)',
              borderRadius: 12,
              border: '1px solid var(--me-border)',
              marginBottom: 18,
              display: 'flex',
              gap: 12,
              alignItems: 'center',
            }}
          >
            <img
              src={selectedItem.image}
              alt={selectedItem.name}
              style={{ width: 54, height: 54, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.3 }}>{selectedItem.name}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 6,
                      border: '1px solid var(--me-border)',
                      background: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Minus size={13} />
                  </button>
                  <span style={{ fontWeight: 600, fontSize: 14, minWidth: 18, textAlign: 'center' }}>{quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQuantity((q) => q + 1)}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 6,
                      border: '1px solid var(--me-border)',
                      background: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                <span style={{ fontWeight: 700, fontSize: 15 }}>₹{totalAmount}</span>
              </div>
            </div>
          </div>

          <form onSubmit={handleCheckout}>
            <label htmlFor="customer-name" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              Your Name
            </label>
            <input
              id="customer-name"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
              maxLength={100}
              placeholder="Enter your name"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid var(--me-border)',
                fontSize: 14,
                marginBottom: 16,
                backgroundColor: '#fff',
              }}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                paddingTop: 12,
                borderTop: '1px solid var(--me-border)',
                marginBottom: 16,
              }}
            >
              <span style={{ fontSize: 13, color: 'var(--me-muted)' }}>Total to pay</span>
              <span style={{ fontWeight: 700, fontSize: 18 }}>₹{totalAmount}</span>
            </div>

            <button
              type="submit"
              disabled={submitting || !customerName.trim()}
              style={{
                width: '100%',
                padding: '13px 16px',
                borderRadius: 10,
                border: 'none',
                backgroundColor: submitting ? '#ea580c' : 'var(--me-accent)',
                color: '#fff',
                fontWeight: 600,
                fontSize: 15,
              }}
            >
              {submitting ? 'Processing Order & Payment...' : `Pay ₹${totalAmount} & Place Order`}
            </button>
          </form>

          {slowNotice && submitting && (
            <div
              style={{
                marginTop: 14,
                padding: '12px 14px',
                borderRadius: 10,
                backgroundColor: '#fffbeb',
                border: '1px solid #fde68a',
                color: '#92400e',
                fontSize: 13,
                lineHeight: 1.45,
              }}
            >
              Your order is taking a little longer to process. Please wait while we complete your request.
            </div>
          )}

          {error && (
            <div
              style={{
                marginTop: 14,
                padding: '12px 14px',
                borderRadius: 10,
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: 13,
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {latestOrder && !submitting && (
            <div
              style={{
                marginTop: 16,
                padding: '14px',
                borderRadius: 10,
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                color: '#166534',
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 6 }}>
                <CheckCircle2 size={16} /> Order Confirmation
              </div>
              <div>
                Order Status: <strong>{latestOrder.status}</strong>
              </div>
              {latestOrder.payment_status && (
                <div>
                  Payment Status: <strong>{latestOrder.payment_status}</strong>
                </div>
              )}
              <div style={{ marginTop: 4, fontSize: 12, opacity: 0.85 }}>
                Reference: <span className="mono">{latestOrder.id ? latestOrder.id.slice(0, 8) : 'N/A'}</span>
              </div>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
};
