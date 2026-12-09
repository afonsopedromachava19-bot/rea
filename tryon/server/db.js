import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), '.data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'provador.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    domain TEXT NOT NULL,
    price_cents INTEGER NOT NULL DEFAULT 200,
    currency TEXT NOT NULL DEFAULT 'USD',
    created_at TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    image_url TEXT NOT NULL,
    price_cents INTEGER,
    source_url TEXT,
    manual INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    checkout_id TEXT,
    created_at TEXT NOT NULL,
    generated_at TEXT,
    paid_at TEXT,
    ended_at TEXT
  );
  CREATE INDEX IF NOT EXISTS sessions_store ON sessions(store_id);
`);

const now = () => new Date().toISOString();

export function slugify(input) {
  return input
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function upsertStore({ url, name, domain, priceCents, currency }) {
  const existing = db.prepare('SELECT * FROM stores WHERE url = ?').get(url);
  if (existing) {
    db.prepare('UPDATE stores SET name = ?, last_seen_at = ? WHERE id = ?').run(name, now(), existing.id);
    if (Number(priceCents) > 0) {
      db.prepare('UPDATE stores SET price_cents = ? WHERE id = ?').run(Math.round(Number(priceCents)), existing.id);
    }
    if (currency) {
      db.prepare('UPDATE stores SET currency = ? WHERE id = ?').run(String(currency).toUpperCase(), existing.id);
    }
    return getStore(existing.slug);
  }
  let slug = slugify(domain) || 'loja';
  let candidate = slug;
  let n = 2;
  while (db.prepare('SELECT 1 FROM stores WHERE slug = ?').get(candidate)) {
    candidate = `${slug}-${n++}`;
  }
  const price = Number(priceCents) > 0 ? Math.round(Number(priceCents)) : 200;
  const money = currency ? String(currency).toUpperCase() : 'USD';
  db.prepare(
    'INSERT INTO stores (slug, name, url, domain, price_cents, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(candidate, name, url, domain, price, money, now());
  return getStore(candidate);
}

export function getStore(slug) {
  const store = db.prepare('SELECT * FROM stores WHERE slug = ?').get(slug);
  if (!store) return null;
  return { ...store, products: listProducts(store.id) };
}

export function getStoreById(id) {
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(id);
  if (!store) return null;
  return { ...store, products: listProducts(store.id) };
}

export function listStores() {
  return db
    .prepare(
      `SELECT s.id, s.slug, s.name, s.domain, s.created_at,
              (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id) AS product_count
       FROM stores s ORDER BY s.created_at DESC LIMIT 60`,
    )
    .all();
}

export function touchStore(id) {
  db.prepare('UPDATE stores SET last_seen_at = ? WHERE id = ?').run(now(), id);
}

export function replaceScannedProducts(storeId, products) {
  db.prepare('DELETE FROM products WHERE store_id = ? AND manual = 0').run(storeId);
  const insert = db.prepare(
    'INSERT INTO products (store_id, title, image_url, price_cents, source_url, manual, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
  );
  for (const p of products) {
    insert.run(storeId, p.title, p.imageUrl, p.priceCents ?? null, p.sourceUrl ?? null, now());
  }
}

export function addManualProduct(storeId, { title, imageUrl, priceCents }) {
  db.prepare(
    'INSERT INTO products (store_id, title, image_url, price_cents, source_url, manual, created_at) VALUES (?, ?, ?, ?, NULL, 1, ?)',
  ).run(storeId, title, imageUrl, priceCents ?? null, now());
  return listProducts(storeId);
}

export function listProducts(storeId) {
  return db.prepare('SELECT * FROM products WHERE store_id = ? ORDER BY id').all(storeId);
}

export function getProduct(id) {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
}

export function createSession({ store, product }) {
  const id = crypto.randomUUID();
  db.prepare(
    'INSERT INTO sessions (id, store_id, product_id, status, amount_cents, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, store.id, product.id, 'started', store.price_cents, store.currency, now());
  touchStore(store.id);
  return getSession(id);
}

export function getSession(id) {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
}

export function updateSession(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE sessions SET ${sets} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
}

export function sessionsByStatus(statuses) {
  const marks = statuses.map(() => '?').join(', ');
  return db.prepare(`SELECT * FROM sessions WHERE status IN (${marks})`).all(...statuses);
}

export function overview() {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const stale = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

  const stores = db.prepare('SELECT * FROM stores ORDER BY created_at DESC').all();
  const rows = stores.map((store) => {
    const stats = db
      .prepare(
        `SELECT
           COUNT(*) AS sessions,
           SUM(CASE WHEN generated_at IS NOT NULL THEN 1 ELSE 0 END) AS generated,
           SUM(CASE WHEN paid_at IS NOT NULL THEN 1 ELSE 0 END) AS paid,
           SUM(CASE WHEN status IN ('abandoned','expired') THEN 1 ELSE 0 END) AS abandoned,
           SUM(CASE WHEN paid_at IS NOT NULL THEN amount_cents ELSE 0 END) AS revenue,
           MAX(created_at) AS last_session
         FROM sessions WHERE store_id = ?`,
      )
      .get(store.id);
    const recent = db
      .prepare('SELECT COUNT(*) AS n FROM sessions WHERE store_id = ? AND created_at >= ?')
      .get(store.id, since).n;
    return {
      slug: store.slug,
      name: store.name,
      domain: store.domain,
      createdAt: store.created_at,
      priceCents: store.price_cents,
      currency: store.currency,
      sessions: stats.sessions ?? 0,
      generated: stats.generated ?? 0,
      paid: stats.paid ?? 0,
      abandoned: stats.abandoned ?? 0,
      revenueCents: stats.revenue ?? 0,
      active: recent > 0,
      gaveUp: stats.sessions === 0 && store.created_at < stale,
      lastSession: stats.last_session,
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      sessions: acc.sessions + r.sessions,
      generated: acc.generated + r.generated,
      paid: acc.paid + r.paid,
      abandoned: acc.abandoned + r.abandoned,
      revenueCents: acc.revenueCents + r.revenueCents,
    }),
    { sessions: 0, generated: 0, paid: 0, abandoned: 0, revenueCents: 0 },
  );

  return {
    stores: rows,
    totals: {
      ...totals,
      stores: rows.length,
      activeStores: rows.filter((r) => r.active).length,
      gaveUpStores: rows.filter((r) => r.gaveUp).length,
      conversion: totals.generated ? Math.round((totals.paid / totals.generated) * 100) : 0,
    },
  };
}

export default db;
