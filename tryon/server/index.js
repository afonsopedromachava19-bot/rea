import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  upsertStore,
  getStore,
  getStoreById,
  listStores,
  replaceScannedProducts,
  addManualProduct,
  getProduct,
  createSession,
  getSession,
  updateSession,
  sessionsByStatus,
  overview,
} from './db.js';
import { scanStore } from './scan.js';
import { generateTryOn, fetchImage, providerInfo } from './tryon.js';
import * as payments from './payments.js';
import * as media from './media.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3001);
const PUBLIC_URL = (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    cb(ok ? null : new Error('Envia uma imagem JPEG, PNG ou WebP.'), ok);
  },
});

// ---------------------------------------------------------------- admin gate

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const adminToken = ADMIN_PASSWORD
  ? crypto.createHash('sha256').update(`provador:${ADMIN_PASSWORD}`).digest('hex')
  : '';

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function adminAllowed(req) {
  if (!ADMIN_PASSWORD) return true;
  const value = readCookie(req, 'provador_admin');
  if (!value || value.length !== adminToken.length) return false;
  return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(adminToken));
}

function requireAdmin(req, res, next) {
  if (adminAllowed(req)) return next();
  res.status(401).json({ error: 'password_required' });
}

// ------------------------------------------------------------------ helpers

const nowIso = () => new Date().toISOString();

function sessionPayload(session) {
  const store = getStoreById(session.store_id);
  return {
    id: session.id,
    status: session.status,
    paid: Boolean(session.paid_at),
    hasPhoto: media.hasPhoto(session.id),
    hasResult: Boolean(media.getResult(session.id)),
    amountCents: session.amount_cents,
    currency: session.currency,
    expiresAt: media.expiresAt(session.id),
    store: store ? { slug: store.slug, name: store.name } : null,
    product: store?.products.find((p) => p.id === session.product_id) ?? null,
    demo: providerInfo().demo,
    paymentsConfigured: payments.isConfigured(),
  };
}

// ------------------------------------------------------------------- routes

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ...providerInfo(), paymentsConfigured: payments.isConfigured() });
});

app.post('/api/stores/scan', async (req, res) => {
  try {
    const scanned = await scanStore(req.body?.url);
    const store = upsertStore({
      url: scanned.url,
      name: scanned.name,
      domain: scanned.domain,
      priceCents: req.body?.priceCents,
      currency: req.body?.currency,
    });
    replaceScannedProducts(store.id, scanned.products);
    res.json({ store: getStore(store.slug), found: scanned.products.length });
  } catch (error) {
    res.status(422).json({ error: error.message || 'Não foi possível ler essa loja.' });
  }
});

app.get('/api/stores', (_req, res) => {
  res.json({ stores: listStores() });
});

app.get('/api/stores/:slug', (req, res) => {
  const store = getStore(req.params.slug);
  if (!store) return res.status(404).json({ error: 'Loja não encontrada.' });
  res.json({ store });
});

app.post('/api/stores/:slug/products', (req, res) => {
  const store = getStore(req.params.slug);
  if (!store) return res.status(404).json({ error: 'Loja não encontrada.' });
  const { title, imageUrl, priceCents } = req.body || {};
  if (!title || !imageUrl) return res.status(400).json({ error: 'Indica o nome e a imagem da peça.' });
  const products = addManualProduct(store.id, { title, imageUrl, priceCents });
  res.json({ products });
});

app.post('/api/sessions', (req, res) => {
  const { storeSlug, productId } = req.body || {};
  const store = getStore(storeSlug);
  if (!store) return res.status(404).json({ error: 'Loja não encontrada.' });
  const product = getProduct(Number(productId));
  if (!product || product.store_id !== store.id) {
    return res.status(404).json({ error: 'Peça não encontrada nesta loja.' });
  }
  const session = createSession({ store, product });
  media.register(session.id);
  res.json({ session: sessionPayload(session) });
});

app.post('/api/sessions/:id/photo', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
  if (session.paid_at) return res.status(409).json({ error: 'Esta sessão já terminou.' });

  upload.single('photo')(req, res, (error) => {
    if (error) return res.status(400).json({ error: error.message });
    if (!req.file) return res.status(400).json({ error: 'Nenhuma foto recebida.' });
    media.putPhoto(session.id, req.file.buffer, req.file.mimetype);
    res.json({ ok: true, size: req.file.size });
  });
});

app.post('/api/sessions/:id/generate', async (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
  if (session.paid_at) return res.status(409).json({ error: 'Esta sessão já terminou.' });

  const photo = media.getPhoto(session.id);
  if (!photo) return res.status(400).json({ error: 'Envia primeiro a tua foto.' });

  const store = getStoreById(session.store_id);
  const product = store?.products.find((p) => p.id === session.product_id);
  if (!product) return res.status(404).json({ error: 'Peça não encontrada.' });

  try {
    const garment = await fetchImage(product.image_url);
    const result = await generateTryOn({ person: photo, garment, title: product.title });
    media.putResult(session.id, result.buffer, result.mime);
    updateSession(session.id, { status: 'generated', generated_at: nowIso() });
    res.json({ ok: true, session: sessionPayload(getSession(session.id)) });
  } catch (error) {
    res.status(502).json({ error: error.message || 'A IA não conseguiu gerar a prova.' });
  }
});

app.get('/api/sessions/:id/result', (req, res) => {
  const result = media.getResult(req.params.id);
  if (!result) return res.status(404).json({ error: 'Imagem indisponível ou já apagada.' });
  res.set('Cache-Control', 'no-store, max-age=0');
  res.type(result.mime).send(result.buffer);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
  res.json({ session: sessionPayload(session) });
});

app.post('/api/sessions/:id/pay', async (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
  if (session.paid_at) return res.json({ alreadyPaid: true });

  const store = getStoreById(session.store_id);
  const product = store?.products.find((p) => p.id === session.product_id);
  if (!store || !product) return res.status(404).json({ error: 'Peça não encontrada.' });

  if (!payments.isConfigured()) {
    return res.status(503).json({ error: 'payments_not_configured' });
  }

  try {
    const checkout = await payments.createCheckout({ session, store, product, publicUrl: PUBLIC_URL });
    updateSession(session.id, { checkout_id: checkout.id });
    res.json({ url: checkout.url });
  } catch (error) {
    res.status(502).json({ error: error.message || 'Não foi possível iniciar o pagamento.' });
  }
});

app.get('/api/checkout/return', async (req, res) => {
  const sessionId = String(req.query.prova || '');
  const checkoutId = String(req.query.sid || '');
  const session = getSession(sessionId);
  if (!session) return res.redirect(`${PUBLIC_URL}/?pagamento=erro`);

  try {
    const checkout = await payments.retrieveCheckout(checkoutId);
    if (checkout.payment_status === 'paid') {
      updateSession(sessionId, { status: 'paid', paid_at: nowIso(), checkout_id: checkout.id });
      media.shortenAfterPayment(sessionId);
      return res.redirect(`${PUBLIC_URL}/?prova=${sessionId}&pago=1`);
    }
    return res.redirect(`${PUBLIC_URL}/?prova=${sessionId}&cancelado=1`);
  } catch {
    return res.redirect(`${PUBLIC_URL}/?prova=${sessionId}&cancelado=1`);
  }
});

app.post('/api/sessions/:id/end', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
  media.purge(session.id);
  updateSession(session.id, {
    status: session.paid_at ? 'completed' : 'abandoned',
    ended_at: nowIso(),
  });
  res.json({ ok: true });
});

app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_PASSWORD) return res.json({ ok: true });
  const given = String(req.body?.password || '');
  const expected = Buffer.from(adminToken);
  const candidate = crypto.createHash('sha256').update(`provador:${given}`).digest();
  if (given && crypto.timingSafeEqual(expected, candidate)) {
    res.cookie('provador_admin', adminToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: PUBLIC_URL.startsWith('https://'),
      maxAge: 8 * 3600 * 1000,
      path: '/',
    });
    return res.json({ ok: true });
  }
  res.status(401).json({ error: 'Palavra-passe incorreta.' });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie('provador_admin', { path: '/' });
  res.json({ ok: true });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  res.json({ ...overview(), ...providerInfo(), paymentsConfigured: payments.isConfigured() });
});

// ------------------------------------------------------------ static + boot

const dist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

media.startSweeper((id) => {
  const session = getSession(id);
  if (!session) return;
  updateSession(id, {
    status: session.paid_at ? 'completed' : 'expired',
    ended_at: nowIso(),
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[provador] API em http://0.0.0.0:${PORT} (${providerInfo().demo ? 'demonstração' : 'OpenAI'})`);
});
