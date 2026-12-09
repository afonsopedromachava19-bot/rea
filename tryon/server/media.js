// Photos and generated images live only in process memory, never on disk.
// Everything is dropped when the session ends, expires or is paid for.

const TTL_MS = Number(process.env.SESSION_TTL_MINUTES || 20) * 60 * 1000;
const POST_PAYMENT_MS = 10 * 60 * 1000;

const media = new Map();

export const sessionTtlMs = TTL_MS;

export function register(id) {
  media.set(id, { expiresAt: Date.now() + TTL_MS, photo: null, result: null });
}

export function putPhoto(id, buffer, mime) {
  const entry = media.get(id) || { expiresAt: Date.now() + TTL_MS };
  entry.photo = { buffer, mime };
  entry.result = null;
  media.set(id, entry);
}

export function putResult(id, buffer, mime) {
  const entry = media.get(id);
  if (!entry) return;
  entry.result = { buffer, mime };
}

export function getPhoto(id) {
  return media.get(id)?.photo ?? null;
}

export function getResult(id) {
  return media.get(id)?.result ?? null;
}

export function hasPhoto(id) {
  return Boolean(media.get(id)?.photo);
}

export function expiresAt(id) {
  return media.get(id)?.expiresAt ?? null;
}

export function purge(id) {
  media.delete(id);
}

export function purgeAll() {
  media.clear();
}

// Keep a paid result available only briefly so the buyer can download it.
export function shortenAfterPayment(id) {
  const entry = media.get(id);
  if (entry) entry.expiresAt = Math.min(entry.expiresAt, Date.now() + POST_PAYMENT_MS);
}

export function startSweeper(onExpire) {
  const timer = setInterval(() => {
    const current = Date.now();
    for (const [id, entry] of media.entries()) {
      if (entry.expiresAt <= current) {
        media.delete(id);
        onExpire(id);
      }
    }
  }, 15_000);
  timer.unref?.();
  return timer;
}
