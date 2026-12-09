import { useEffect, useState } from 'react';
import TryOn from './pages/TryOn.jsx';
import StoreSetup from './pages/StoreSetup.jsx';
import Admin from './pages/Admin.jsx';

const ROUTES = [
  { path: '/', label: 'Provador' },
  { path: '/loja', label: 'Para lojas' },
  { path: '/admin', label: 'Painel' },
];

export default function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (next) => {
    window.history.pushState({}, '', next);
    setPath(next);
    window.scrollTo({ top: 0 });
  };

  const Page = path === '/loja' ? StoreSetup : path === '/admin' ? Admin : TryOn;

  return (
    <div className="app">
      <header className="nav">
        <button className="brand" onClick={() => navigate('/')} type="button">
          <span className="brand-mark">P</span>
          <span>
            Provador<em>.ai</em>
          </span>
        </button>
        <nav className="nav-links">
          {ROUTES.map((route) => (
            <button
              key={route.path}
              type="button"
              className={path === route.path ? 'nav-link is-active' : 'nav-link'}
              onClick={() => navigate(route.path)}
            >
              {route.label}
            </button>
          ))}
        </nav>
      </header>

      <Page navigate={navigate} />

      <footer className="footer">
        <span>Provador.ai — prova virtual com IA</span>
        <span className="footer-note">As tuas fotos nunca são guardadas. São apagadas no fim da sessão.</span>
      </footer>
    </div>
  );
}
