import * as cheerio from 'cheerio';

const MAX_BYTES = 4 * 1024 * 1024;
const IMAGE_HINTS = /produto|product|roupa|vestido|camisa|blusa|calca|calça|saia|casaco|jaqueta|shirt|dress|jacket|pants|skirt|coat|top|model|look/i;
const NOISE = /logo|icon|banner|hero|sprite|flag|payment|badge|avatar|swatch|placeholder|favicon|whatsapp|social/i;

export function normalizeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Indica o endereço da loja.');
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(withProtocol);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('O endereço tem de começar por http ou https.');
  return url;
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; ProvadorAI/0.1; +https://provador.ai)',
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'pt-PT,pt;q=0.9,en;q=0.8',
    },
  });
  if (!response.ok) throw new Error(`A loja respondeu com o estado ${response.status}.`);
  const type = response.headers.get('content-type') || '';
  if (!type.includes('html')) throw new Error('O endereço não devolveu uma página HTML.');

  const reader = response.body.getReader();
  let received = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    if (received > MAX_BYTES) {
      reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}

function priceToCents(value) {
  if (value === undefined || value === null) return null;
  const cleaned = String(value).replace(/[^\d.,]/g, '');
  if (!cleaned) return null;
  const normalized = cleaned.includes(',') && cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned.replace(/,/g, '');
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

function absolutize(src, base) {
  if (!src) return null;
  try {
    return new URL(src, base).toString();
  } catch {
    return null;
  }
}

function walkJsonLd(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => walkJsonLd(item, out));
    return;
  }
  const type = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
  if (type.includes('Product')) {
    const image = Array.isArray(node.image) ? node.image[0] : node.image;
    const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
    out.push({
      title: node.name,
      image: typeof image === 'string' ? image : image?.url,
      price: offers?.price ?? offers?.lowPrice,
      url: node.url,
    });
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') walkJsonLd(value, out);
  }
}

export async function scanStore(rawUrl) {
  const url = normalizeUrl(rawUrl);
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);
  const base = url.toString();

  const found = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      walkJsonLd(JSON.parse($(el).text()), found);
    } catch {
      // Ignore malformed structured data and fall back to markup heuristics.
    }
  });

  const structured = found
    .map((item) => ({
      title: (item.title || '').trim(),
      imageUrl: absolutize(item.image, base),
      priceCents: priceToCents(item.price),
      sourceUrl: absolutize(item.url, base),
    }))
    .filter((p) => p.title && p.imageUrl);

  const strong = [];
  const weak = [];
  $('img').each((_, el) => {
    const node = $(el);
    const src = node.attr('src') || node.attr('data-src') || node.attr('data-lazy-src');
    if (!src) return;
    const alt = (node.attr('alt') || '').trim();
    const context = [
      node.attr('class'),
      node.parent().attr('class'),
      node.parent().parent().attr('class'),
      node.closest('a').attr('class'),
      node.closest('li, article, figure, div').attr('class'),
    ]
      .filter(Boolean)
      .join(' ');
    const haystack = `${alt} ${src} ${context}`;
    if (NOISE.test(haystack)) return;

    const looksLikeProduct = IMAGE_HINTS.test(haystack);
    const bigEnough =
      Number(node.attr('width')) >= 240 || /w=|width=|fit=/i.test(src) || node.closest('figure, li, article').length > 0;
    if (!looksLikeProduct && !bigEnough) return;

    const imageUrl = absolutize(src, base);
    if (!imageUrl) return;
    const title =
      alt ||
      node.closest('a').attr('title') ||
      node.closest('a').attr('aria-label') ||
      node.closest('li, article, figure, div').find('h2, h3, h4').first().text().trim();

    (looksLikeProduct ? strong : weak).push({
      title: (title || '').trim().slice(0, 90),
      imageUrl,
      priceCents: null,
      sourceUrl: absolutize(node.closest('a').attr('href'), base) || base,
    });
  });

  const products = [...structured, ...strong, ...weak].filter((p) => p.title);

  const unique = [];
  const seen = new Set();
  for (const product of products) {
    if (seen.has(product.imageUrl)) continue;
    seen.add(product.imageUrl);
    unique.push(product);
    if (unique.length >= 24) break;
  }

  if (!unique.length) {
    const og = absolutize($('meta[property="og:image"]').attr('content'), base);
    if (og) {
      unique.push({
        title: ($('meta[property="og:title"]').attr('content') || 'Destaque da loja').trim(),
        imageUrl: og,
        priceCents: null,
        sourceUrl: base,
      });
    }
  }

  const name = (
    $('meta[property="og:site_name"]').attr('content') ||
    $('title').first().text() ||
    url.hostname
  )
    .trim()
    .slice(0, 80);

  return { url: base, domain: url.hostname.replace(/^www\./, ''), name, products: unique };
}
