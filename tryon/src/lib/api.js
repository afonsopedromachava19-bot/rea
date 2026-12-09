async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: options.body instanceof FormData ? options.headers : { 'content-type': 'application/json', ...options.headers },
  });
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const payload = isJson ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(payload?.error || `Pedido falhou (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export const api = {
  health: () => request('/api/health'),
  listStores: () => request('/api/stores'),
  scanStore: (url, priceCents, currency) =>
    request('/api/stores/scan', { method: 'POST', body: JSON.stringify({ url, priceCents, currency }) }),
  getStore: (slug) => request(`/api/stores/${encodeURIComponent(slug)}`),
  addProduct: (slug, product) =>
    request(`/api/stores/${encodeURIComponent(slug)}/products`, { method: 'POST', body: JSON.stringify(product) }),
  createSession: (storeSlug, productId) =>
    request('/api/sessions', { method: 'POST', body: JSON.stringify({ storeSlug, productId }) }),
  uploadPhoto: (id, file) => {
    const body = new FormData();
    body.append('photo', file);
    return request(`/api/sessions/${id}/photo`, { method: 'POST', body });
  },
  generate: (id) => request(`/api/sessions/${id}/generate`, { method: 'POST' }),
  getSession: (id) => request(`/api/sessions/${id}`),
  pay: (id) => request(`/api/sessions/${id}/pay`, { method: 'POST' }),
  endSession: (id) => request(`/api/sessions/${id}/end`, { method: 'POST' }),
  adminOverview: () => request('/api/admin/overview'),
  adminLogin: (password) =>
    request('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }),
  adminLogout: () => request('/api/admin/logout', { method: 'POST' }),
};

export function resultUrl(sessionId, bust = Date.now()) {
  return `/api/sessions/${sessionId}/result?v=${bust}`;
}

export function money(cents, currency = 'USD') {
  try {
    return new Intl.NumberFormat('pt-PT', { style: 'currency', currency }).format((cents || 0) / 100);
  } catch {
    return `${((cents || 0) / 100).toFixed(2)} ${currency}`;
  }
}
