const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export function providerInfo() {
  return { provider: process.env.OPENAI_API_KEY ? 'openai' : 'demo', demo: !process.env.OPENAI_API_KEY };
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '0.0.0.0' || host === '[::1]' || host === '::1') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  return false;
}

export async function fetchImage(rawUrl) {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Imagem da peça com endereço inválido.');
  if (isPrivateHost(url.hostname)) throw new Error('Imagem da peça num endereço não permitido.');

  const response = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; ProvadorAI/0.1)', accept: 'image/*' },
  });
  if (!response.ok) throw new Error('Não foi possível descarregar a imagem da peça.');

  const mime = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (!ALLOWED_MIME.includes(mime)) throw new Error('A imagem da peça tem de ser JPEG, PNG ou WebP.');

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error('A imagem da peça é demasiado grande.');
  return { buffer, mime };
}

function demoResult(person, garment, title) {
  const toUri = (image) => `data:${image.mime};base64,${image.buffer.toString('base64')}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1280" viewBox="0 0 1024 1280">
  <rect width="1024" height="1280" fill="#0d0d11"/>
  <text x="64" y="88" fill="#f3efe6" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="600">Modo de demonstração</text>
  <text x="64" y="128" fill="#8f8f9c" font-family="Helvetica, Arial, sans-serif" font-size="20">Adiciona OPENAI_API_KEY para gerar a prova real.</text>
  <image x="64" y="176" width="424" height="640" preserveAspectRatio="xMidYMid slice" clip-path="inset(0 round 18)" xlink:href="${toUri(person)}"/>
  <image x="536" y="176" width="424" height="640" preserveAspectRatio="xMidYMid slice" clip-path="inset(0 round 18)" xlink:href="${toUri(garment)}"/>
  <text x="64" y="868" fill="#8f8f9c" font-family="Helvetica, Arial, sans-serif" font-size="22">A tua foto</text>
  <text x="536" y="868" fill="#8f8f9c" font-family="Helvetica, Arial, sans-serif" font-size="22">${escapeXml(title || 'Peça escolhida')}</text>
  <rect x="64" y="912" width="896" height="2" fill="#26262f"/>
  <text x="64" y="984" fill="#e8c37a" font-family="Helvetica, Arial, sans-serif" font-size="24">A prova final é gerada por IA e nunca é guardada em disco.</text>
</svg>`;
  return { buffer: Buffer.from(svg), mime: 'image/svg+xml' };
}

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
}

const PROMPT = (title) => `Photorealistic virtual try-on photograph.

Image 1 is the customer. Keep the person exactly the same: same face, hair, skin tone, body shape, pose, framing and background. Do not change their identity or body.
Image 2 is the garment${title ? ` ("${title}")` : ''}. Dress the person in that exact garment, replacing only their current clothing.
Match the garment's colour, pattern, fabric texture, cut and details faithfully. Fit it naturally to the body with realistic folds, shadows and lighting that match the scene.
Return a single clean photograph of the same person wearing the garment. No text, no watermark, no extra people, no collage.`;

export async function generateTryOn({ person, garment, title }) {
  const info = providerInfo();
  if (info.demo) return demoResult(person, garment, title);

  const form = new FormData();
  form.append('model', process.env.TRYON_MODEL || 'gpt-image-1');
  form.append('prompt', PROMPT(title));
  form.append('size', '1024x1536');
  form.append('quality', 'medium');
  form.append('n', '1');
  form.append('image[]', new Blob([person.buffer], { type: person.mime }), 'pessoa.jpg');
  form.append('image[]', new Blob([garment.buffer], { type: garment.mime }), 'peca.jpg');

  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const response = await fetch(`${base}/images/edits`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: form,
    signal: AbortSignal.timeout(180_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`O serviço de IA recusou o pedido (${response.status}). ${detail.slice(0, 200)}`.trim());
  }

  const payload = await response.json();
  const b64 = payload?.data?.[0]?.b64_json;
  if (!b64) throw new Error('O serviço de IA não devolveu nenhuma imagem.');
  return { buffer: Buffer.from(b64, 'base64'), mime: 'image/png' };
}
