import { useCallback, useEffect, useState } from 'react';
import { api, money } from '../lib/api';

function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat ${tone || ''}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export default function Admin() {
  const [data, setData] = useState(null);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const out = await api.adminOverview();
      setData(out);
      setLocked(false);
      setError('');
    } catch (e) {
      if (e.status === 401) setLocked(true);
      else setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.adminLogin(password);
      setPassword('');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.adminLogout();
    setData(null);
    setLocked(true);
  }

  if (locked) {
    return (
      <main className="page">
        <section className="panel narrow">
          <h2>Painel do dono</h2>
          <p className="muted">Introduz a palavra-passe para ver as lojas e as sessões.</p>
          <form className="row" onSubmit={login}>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Palavra-passe"
              aria-label="Palavra-passe"
            />
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'A entrar…' : 'Entrar'}
            </button>
          </form>
          {error && <p className="error">{error}</p>}
        </section>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="page">
        <p className="muted">A carregar painel…</p>
        {error && <p className="error">{error}</p>}
      </main>
    );
  }

  return (
    <main className="page">
      <div className="store-head">
        <div>
          <p className="eyebrow">Painel</p>
          <h1>Estado do produto</h1>
          <p className="muted">Lojas, sessões e desistências em tempo real.</p>
        </div>
        <div className="row">
          <button className="btn ghost" type="button" onClick={load}>
            Atualizar
          </button>
          <button className="btn ghost" type="button" onClick={logout}>
            Sair
          </button>
        </div>
      </div>

      <div className="stats">
        <Stat label="Lojas ativas" value={data.totals.activeStores} hint={`${data.totals.stores} lojas registadas`} tone="good" />
        <Stat label="Lojas que desistiram" value={data.totals.gaveUpStores} hint="Sem sessões há mais de 7 dias" tone="bad" />
        <Stat label="Sessões" value={data.totals.sessions} hint={`${data.totals.generated} provas geradas`} />
        <Stat label="Desistências" value={data.totals.abandoned} hint="Sessões sem pagamento" tone="bad" />
        <Stat label="Provas pagas" value={data.totals.paid} hint={`${data.totals.conversion}% de conversão`} tone="good" />
        <Stat label="Receita" value={money(data.totals.revenueCents, 'USD')} hint="Total acumulado" />
      </div>

      <section className="panel">
        <h2>Lojas</h2>
        {data.stores.length === 0 ? (
          <div className="empty">Ainda não há lojas registadas. Usa o separador “Para lojas” para adicionar a primeira.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Estado</th>
                  <th>Sessões</th>
                  <th>Provas</th>
                  <th>Pagas</th>
                  <th>Desistiram</th>
                  <th>Receita</th>
                </tr>
              </thead>
              <tbody>
                {data.stores.map((store) => (
                  <tr key={store.slug}>
                    <td>
                      <strong>{store.name}</strong>
                      <span className="muted block small">{store.domain}</span>
                    </td>
                    <td>
                      {store.active ? (
                        <span className="tag good">ativa</span>
                      ) : store.gaveUp ? (
                        <span className="tag bad">desistiu</span>
                      ) : (
                        <span className="tag">sem sessões</span>
                      )}
                    </td>
                    <td>{store.sessions}</td>
                    <td>{store.generated}</td>
                    <td>{store.paid}</td>
                    <td>{store.abandoned}</td>
                    <td>{money(store.revenueCents, store.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Estado do motor</h2>
        <div className="row wrap">
          <span className={data.demo ? 'tag bad' : 'tag good'}>
            IA: {data.demo ? 'modo demonstração' : data.provider}
          </span>
          <span className={data.paymentsConfigured ? 'tag good' : 'tag'}>
            Pagamentos: {data.paymentsConfigured ? 'Stripe ligado' : 'por configurar'}
          </span>
        </div>
      </section>
    </main>
  );
}
