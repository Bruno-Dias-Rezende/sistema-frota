import Link from 'next/link';
import { MARCA } from '@/lib/marca';

export default function Inicio() {
  return (
    <main className="p-inicio">
      {MARCA.logo && <img src={MARCA.logo} alt={MARCA.empresa} className="m-logo" />}
      <h1>{MARCA.sistema}</h1>
      <div className="p-cards">
        <Link className="p-card" href="/m/combustivel">
          <span className="p-card-ico">⛽</span>
          <b>Sou motorista</b>
          <span>Registrar abastecimento pelo celular</span>
        </Link>
        <Link className="p-card" href="/conferencia">
          <span className="p-card-ico">✔️</span>
          <b>Conferência</b>
          <span>Conferir fotos, multas, cadastros</span>
        </Link>
      </div>
    </main>
  );
}
