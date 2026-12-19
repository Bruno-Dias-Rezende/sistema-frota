// Demonstração: as MESMAS telas do sistema, ligadas a um banco simulado (demo/mock.ts).
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import AppMotorista from '../src/components/combustivel/AppMotorista';
import Conferencia from '../src/components/combustivel/Conferencia';
import { MARCA } from '../src/lib/marca';
import { mockConferencia, mockMotorista } from './mock';

declare const __LOGO__: string;
MARCA.logo = __LOGO__;

// Na demonstração a página roda num quadro que não libera o GPS: simula o celular parado no posto de exemplo.
try {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback) =>
        setTimeout(() => ok({ coords: { latitude: 0.0357, longitude: -51.0703, accuracy: 12 } } as GeolocationPosition), 500),
    },
  });
} catch { /* mantém o do navegador */ }

function Demo() {
  const [vista, setVista] = useState<'motorista' | 'conferente'>(() => (location.hash === '#conferente' ? 'conferente' : 'motorista'));
  const [larga, setLarga] = useState(() => innerWidth >= 1440);
  const [k, setK] = useState(0);
  useEffect(() => {
    const r = () => setLarga(innerWidth >= 1440);
    addEventListener('resize', r);
    return () => removeEventListener('resize', r);
  }, []);
  const ir = (v: 'motorista' | 'conferente') => { setVista(v); setK((x) => x + 1); try { history.replaceState(null, '', '#' + v); } catch { /* */ } };

  return (
    <div className="demo">
      <div className="demo-barra">
        <b>Protótipo · dados de exemplo</b>
        {!larga && (
          <div className="c-seg">
            <button className={vista === 'motorista' ? 'ativo' : ''} onClick={() => ir('motorista')}>Celular do motorista</button>
            <button className={vista === 'conferente' ? 'ativo' : ''} onClick={() => ir('conferente')}>Conferente</button>
          </div>
        )}
        <span className="demo-dica">CPF para testar: <b>9876</b> (Pedro) ou <b>1234</b> + <b>56</b> (João). Na conferência, use ↻ para ver o que o motorista enviou.</span>
      </div>
      {larga ? (
        <div className="demo-lado">
          <div className="demo-celular"><div className="demo-tela"><AppMotorista api={mockMotorista} /></div></div>
          <div className="demo-pc"><Conferencia api={mockConferencia} /></div>
        </div>
      ) : vista === 'motorista' ? (
        <AppMotorista key={k} api={mockMotorista} />
      ) : (
        <Conferencia key={k} api={mockConferencia} />
      )}
    </div>
  );
}

createRoot(document.getElementById('raiz')!).render(<Demo />);
