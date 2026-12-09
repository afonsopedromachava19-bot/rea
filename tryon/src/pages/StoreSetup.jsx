import { useState } from 'react';
import { api, money } from '../lib/api';

export default function StoreSetup({ navigate }) {
  const [url, setUrl] = useState('');
  const [price, setPrice] = useState('2.00');
  const [store, setStore] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [manual, setManual] = useState({ title: '', imageUrl: '' });

  async function scan(event) {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy('A ler a loja…');
    setError('');
    try {
      const priceCents = Math.max(50, Math.round((Number(price.replace(',', '.')) || 2) * 100));
      const out = await api.scanStore(url.trim(), priceCents);
      setStore(out.store);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function addProduct(event) {
    event.preventDefault();
    if (!manual.title.trim() || !manual.imageUrl.trim()) return;
    setError('');
    try {
      await api.addProduct(store.slug, { title: manual.title.trim(), imageUrl: manual.imageUrl.trim() });
      const { store: fresh } = await api.getStore(store.slug);
      setStore(fresh);
      setManual({ title: '', imageUrl: '' });
    } catch (e) {
      setError(e.message);
    }
  }

  const embed = store
    ? `<iframe src="${window.location.origin}/?loja=${store.slug}" width="100%" height="900" style="border:0" title="Provador ${store.name}"></iframe>`
    : '';

  return (
    <main className="page">
      <section className="hero compact">
        <p className="eyebrow">Para lojas</p>
        <h1>O teu catálogo no provador.</h1>
        <p className="lede">
          Cola o endereço da tua loja. Lemos as peças e deixamos o provador pronto a testar — sem instalar nada.
        </p>
      </section>

      <form className="panel store-form" onSubmit={scan}>
        <div className="row">
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="www.minhaloja.com"
            aria-label="Endereço da loja"
          />
          <input
            className="price-input"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            aria-label="Preço da prova"
            inputMode="decimal"
          />
          <button className="btn" type="submit" disabled={Boolean(busy)}>
            {busy || 'Ler loja'}
          </button>
        </div>
        <p className="muted small">O segundo campo é o preço que cobras por cada prova desbloqueada (USD).</p>
        {error && <p className="error">{error}</p>}
      </form>

      {store && (
        <>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>{store.name}</h2>
                <p className="muted">
                  {store.domain} · {store.products.length} peças importadas · prova a {money(store.price_cents, store.currency)}
                </p>
              </div>
              <button className="btn" type="button" onClick={() => navigate(`/?loja=${store.slug}`)}>
                Testar provador
              </button>
            </div>

            {store.products.length === 0 ? (
              <div className="empty">
                Não encontrámos peças na página inicial. Adiciona as peças em baixo, ou indica o endereço de uma página de
                produto.
              </div>
            ) : (
              <div className="grid compact-grid">
                {store.products.map((item) => (
                  <div key={item.id} className="card static">
                    <span className="thumb">
                      <img src={item.image_url} alt={item.title} loading="lazy" />
                    </span>
                    <span className="card-body">
                      <span className="card-title">{item.title}</span>
                      {item.price_cents ? <span className="card-price">{money(item.price_cents, store.currency)}</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Integrar na loja</h2>
            <p className="muted">
              Cola este bloco na página do produto. O cliente prova a peça sem sair do site.
            </p>
            <pre className="snippet">{embed}</pre>
            <p className="muted small">
              Ligação directa para testar: <a href={`/?loja=${store.slug}`}>/?loja={store.slug}</a>
            </p>
          </section>

          <section className="panel">
            <h2>Adicionar peça à mão</h2>
            <p className="muted">Útil quando a loja carrega os produtos por JavaScript.</p>
            <form className="row wrap" onSubmit={addProduct}>
              <input
                value={manual.title}
                onChange={(event) => setManual({ ...manual, title: event.target.value })}
                placeholder="Nome da peça"
                aria-label="Nome da peça"
              />
              <input
                value={manual.imageUrl}
                onChange={(event) => setManual({ ...manual, imageUrl: event.target.value })}
                placeholder="https://…/peca.jpg"
                aria-label="Imagem da peça"
              />
              <button className="btn ghost" type="submit">
                Adicionar
              </button>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
