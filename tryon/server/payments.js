// Minimal Stripe Checkout client over the REST API (no SDK dependency).

const API = 'https://api.stripe.com/v1';

export function isConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

function form(params) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) body.append(key, String(value));
  }
  return body;
}

async function call(path, body) {
  const response = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Stripe respondeu ${response.status}`);
  }
  return payload;
}

export async function createCheckout({ session, store, product, publicUrl }) {
  const params = {
    mode: 'payment',
    'line_items[0][quantity]': 1,
    'line_items[0][price_data][currency]': session.currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': session.amount_cents,
    'line_items[0][price_data][product_data][name]': `Prova virtual — ${product.title}`.slice(0, 120),
    'line_items[0][price_data][product_data][description]': `Provador de ${store.name}`.slice(0, 200),
    success_url: `${publicUrl}/api/checkout/return?prova=${session.id}&sid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${publicUrl}/?prova=${session.id}&cancelado=1`,
    'metadata[session]': session.id,
    'metadata[store]': store.slug,
  };
  return call('/checkout/sessions', form(params));
}

export async function retrieveCheckout(id) {
  return call(`/checkout/sessions/${encodeURIComponent(id)}`);
}
