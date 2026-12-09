import { useEffect, useMemo, useRef, useState } from 'react';
import { api, money, resultUrl as buildResultUrl } from '../lib/api';

function clock(seconds) {
  const safe = Math.max(0, seconds || 0);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export default function TryOn({ navigate }) {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const [stores, setStores] = useState([]);
  const [store, setStore] = useState(null);
  const [product, setProduct] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [storeInput, setStoreInput] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    const prova = params.get('prova');
    const loja = params.get('loja');
    (async () => {
      try {
        if (prova) {
          const { session: loaded } = await api.getSession(prova);
          setSession(loaded);
          if (loaded.store) {
            const { store: found } = await api.getStore(loaded.store.slug);
            setStore(found);
            setProduct(loaded.product);
          }
          if (loaded.hasResult) setResult(buildResultUrl(loaded.id));
          if (params.get('pago')) setNotice('Pagamento confirmado. Guarda a tua imagem antes de sair — ela é apagada quando a sessão terminar.');
          if (params.get('cancelado')) setNotice('Pagamento cancelado. A pré-visualização continua disponível.');
          return;
        }
        if (loja) {
          const { store: found } = await api.getStore(loja);
          setStore(found);
          setProduct(found.products[0] ?? null);
          return;
        }
        const out = await api.listStores();
        setStores(out.stores);
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [params]);

  useEffect(() => {
    if (!session?.expiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) {
        clearInterval(id);
        setResult((current) => {
          if (!current) return current;
          setNotice('Sessão terminou. As fotos foram apagadas.');
          return null;
        });
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [session]);

  function resetFlow() {
    setPhoto(null);
    setSession(null);
    setResult(null);
    setError('');
    setNotice('');
    setRemaining(0);
  }

  function pickFile(file) {
    if (!file.type.startsWith('image/')) {
      setError('Envia uma imagem (JPEG, PNG ou WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('A imagem tem de ter menos de 10 MB.');
      return;
    }
    setError('');
    setPhoto({ file, url: URL.createObjectURL(file) });
  }

  async function openStore(event) {
    event?.preventDefault();
    if (!storeInput.trim()) return;
    setBusy('A ler a loja…');
    setError('');
    try {
      const out = await api.scanStore(storeInput.trim());
      setStore(out.store);
      setProduct(out.store.products[0] ?? null);
      setStoreInput('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function openStoreBySlug(slug) {
    setBusy('A abrir a loja…');
    setError('');
    try {
      const { store: found } = await api.getStore(slug);
      setStore(found);
      setProduct(found.products[0] ?? null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  function selectProduct(next) {
    if (next.id === product?.id) return;
    setProduct(next);
    resetFlow();
  }

  async function tryOn() {
    if (!photo || !product || !store) return;
    setBusy('A preparar a sessão…');
    setError('');
    setNotice('');
    try {
      const created = await api.createSession(store.slug, product.id);
      setSession(created.session);
      setBusy('A enviar a tua foto…');
      await api.uploadPhoto(created.session.id, photo.file);
      setBusy('A IA está a vestir-te…');
      await api.generate(created.session.id);
      const { session: fresh } = await api.getSession(created.session.id);
      setSession(fresh);
      setResult(buildResultUrl(created.session.id));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function pay() {
    if (!session) return;
    setBusy('A abrir o pagamento…');
    setError('');
    try {
      const out = await api.pay(session.id);
      if (out.url) {
        window.location.href = out.url;
        return;
      }
    } catch (e) {
      setNotice(
        e.status === 503
          ? 'O pagamento está a ser configurado. Podes terminar a sessão para apagar as fotos.'
          : e.message,
      );
    } finally {
      setBusy('');
    }
  }

  async function finish() {
    if (session) {
      try {
        await api.endSession(session.id);
      } catch {
        // The session may already be gone; the local state is what matters.
      }
    }
    resetFlow();
    setNotice('Sessão terminada. As fotos foram apagadas.');
  }

  if (!store) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Provador virtual com IA</p>
          <h1>
            Experimenta a roupa
            <br />
            antes de a comprar.
          </h1>
          <p className="lede">
            Escolhe a loja, envia uma foto e vê a peça vestida em segundos. As fotos nunca ficam guardadas:
            desaparecem quando a sessão termina.
          </p>
        </section>

        {stores.length > 0 && (
          <section className="panel">
            <h2>Lojas disponíveis</h2>
            <div className="store-list">
              {stores.map((item) => (
                <button key={item.slug} type="button" className="store-chip" onClick={() => openStoreBySlug(item.slug)}>
                  <strong>{item.name}</strong>
                  <small>
                    {item.domain} · {item.product_count} peças
                  </small>
                </button>
              ))}
            </div>
          </section>
        )}

        <form className="panel store-form" onSubmit={openStore}>
          <h2>Começar com uma loja</h2>
          <p className="muted">Cola o endereço da loja online. Lemos o catálogo automaticamente.</p>
          <div className="row">
            <input
              value={storeInput}
              onChange={(event) => setStoreInput(event.target.value)}
              placeholder="www.minhaloja.com"
              aria-label="Endereço da loja"
            />
            <button className="btn" type="submit" disabled={Boolean(busy)}>
              {busy || 'Ler loja'}
            </button>
          </div>
          {error && <p className="error">{error}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="store-head">
        <div>
          <p className="eyebrow">Provador</p>
          <h1>{store.name}</h1>
          <p className="muted">
            {store.domain} · {store.products.length} peças
          </p>
        </div>
        <button
          className="btn ghost"
          type="button"
          onClick={() => {
            setStore(null);
            setProduct(null);
            resetFlow();
          }}
        >
          Mudar de loja
        </button>
      </div>

      <div className="tryon-grid">
        <section className="catalog">
          {store.products.length === 0 ? (
            <div className="empty">
              Ainda não há peças nesta loja. O dono pode adicioná-las no separador <strong>Para lojas</strong>.
            </div>
          ) : (
            <div className="grid">
              {store.products.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={product?.id === item.id ? 'card is-selected' : 'card'}
                  onClick={() => selectProduct(item)}
                >
                  <span className="thumb">
                    <img src={item.image_url} alt={item.title} loading="lazy" />
                  </span>
                  <span className="card-body">
                    <span className="card-title">{item.title}</span>
                    {item.price_cents ? <span className="card-price">{money(item.price_cents, store.currency)}</span> : null}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="fitting">
          <div className="fitting-card">
            <header className="fitting-head">
              <h2>Camarim</h2>
              {session && <span className="timer">{clock(remaining)}</span>}
            </header>

            {!product && <p className="muted">Escolhe uma peça à esquerda para começar.</p>}

            {product && (
              <>
                <div className="picked">
                  <img src={product.image_url} alt={product.title} />
                  <div className="picked-text">
                    <strong>{product.title}</strong>
                    {product.price_cents ? (
                      <span className="muted">{money(product.price_cents, store.currency)}</span>
                    ) : null}
                  </div>
                </div>

                {!result && (
                  <div
                    className={dragging ? 'drop is-over' : 'drop'}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      const file = event.dataTransfer.files?.[0];
                      if (file) pickFile(file);
                    }}
                  >
                    {photo ? (
                      <img className="photo" src={photo.url} alt="A tua foto" />
                    ) : (
                      <>
                        <span className="drop-icon">↑</span>
                        <strong>Envia a tua foto</strong>
                        <span className="muted">Tira uma foto ou carrega um ficheiro</span>
                      </>
                    )}
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      capture="user"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) pickFile(file);
                        event.target.value = '';
                      }}
                    />
                    <button className="btn ghost small" type="button" onClick={() => fileRef.current?.click()}>
                      {photo ? 'Trocar foto' : 'Escolher foto'}
                    </button>
                  </div>
                )}

                {error && <p className="error">{error}</p>}
                {notice && <p className="notice">{notice}</p>}

                {!result && (
                  <button className="btn full" type="button" disabled={!photo || Boolean(busy)} onClick={tryOn}>
                    {busy || (session ? 'Experimentar de novo' : 'Experimentar agora')}
                  </button>
                )}

                {result && (
                  <>
                    <div className="result">
                      <img src={result} alt="Prova virtual" />
                      {!session?.paid && <span className="watermark">PRÉ-VISUALIZAÇÃO</span>}
                    </div>
                    <p className="privacy">
                      Esta imagem vive só nesta sessão. É apagada quando terminares ou quando o tempo acabar.
                    </p>
                    <div className="actions">
                      {session?.paid ? (
                        <a className="btn full" href={result} download="provador.png">
                          Guardar imagem
                        </a>
                      ) : (
                        <button
                          className="btn full"
                          type="button"
                          disabled={Boolean(busy) || !session?.paymentsConfigured}
                          onClick={pay}
                        >
                          {session?.paymentsConfigured
                            ? `Desbloquear por ${money(session.amountCents, session.currency)}`
                            : 'Pagamento em configuração'}
                        </button>
                      )}
                      <button className="btn ghost full" type="button" onClick={finish}>
                        Terminar e apagar fotos
                      </button>
                    </div>
                  </>
                )}

                {session?.demo && (
                  <p className="demo-note">
                    Modo de demonstração: a prova real é gerada quando o serviço de IA estiver configurado.
                  </p>
                )}
              </>
            )}
          </div>

          <p className="privacy-foot">Sem armazenamento de fotos. Nada é enviado para o teu histórico.</p>
        </aside>
      </div>
    </main>
  );
}
