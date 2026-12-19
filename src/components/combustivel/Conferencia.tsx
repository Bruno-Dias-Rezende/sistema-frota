'use client';
// Tela do conferente: fila de abastecimentos com foto, conferência, consulta de multas, eventos e cadastros.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Abastecimento, ConferenciaApi, Evento, QuemDirigia, TabelaCadastro } from '@/lib/combustivel/tipos';
import { ALERTAS, NOME_COMBUSTIVEL, NOME_STATUS, dataHora, distancia, numero, placaFmt, reais, textoAlerta } from '@/lib/combustivel/tipos';
import { MARCA } from '@/lib/marca';
import { Marca } from './AppMotorista';

type Aba = 'fila' | 'multas' | 'eventos' | 'cadastros';

const dec = (s: string) => {
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export default function Conferencia({ api }: { api: ConferenciaApi }) {
  const [usuario, setUsuario] = useState<{ email: string; conferente: boolean } | null | undefined>(undefined);
  const [aba, setAba] = useState<Aba>('fila');

  useEffect(() => {
    api.usuario().then(setUsuario).catch(() => setUsuario(null));
  }, [api]);

  if (usuario === undefined) return <div className="c-carregando">Carregando…</div>;
  if (!usuario) return <LoginConferente api={api} onOk={() => api.usuario().then(setUsuario)} />;

  return (
    <div className="c-app">
      <header className="c-topo">
        <div className="c-topo-esq">
          <Marca />
          <span className="c-topo-sis">{MARCA.sistema}</span>
        </div>
        <nav className="c-abas">
          {([['fila', 'Conferência'], ['multas', 'Multas'], ['eventos', 'Celulares e trocas'], ['cadastros', 'Cadastros']] as [Aba, string][]).map(([k, t]) => (
            <button key={k} className={`c-aba ${aba === k ? 'c-aba-ativa' : ''}`} onClick={() => setAba(k)}>{t}</button>
          ))}
        </nav>
        <div className="c-topo-dir">
          <span className="c-usuario">{usuario.email.split('@')[0]}</span>
          <button className="c-btn c-btn-fantasma" onClick={async () => { await api.sair(); setUsuario(null); }}>Sair</button>
        </div>
      </header>
      {!usuario.conferente ? (
        <div className="c-vazio">
          <h2>Sem permissão de conferente</h2>
          <p>Peça ao administrador para incluir seu usuário na tabela <code>comb_conferentes</code>.</p>
        </div>
      ) : (
        <main className="c-main">
          {aba === 'fila' && <Fila api={api} />}
          {aba === 'multas' && <Multas api={api} />}
          {aba === 'eventos' && <Eventos api={api} />}
          {aba === 'cadastros' && <Cadastros api={api} />}
        </main>
      )}
    </div>
  );
}

function LoginConferente({ api, onOk }: { api: ConferenciaApi; onOk: () => void }) {
  const [u, setU] = useState('');
  const [s, setS] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <div className="c-login-fundo">
      <form
        className="c-login"
        onSubmit={async (e) => {
          e.preventDefault();
          setEnviando(true);
          const r = await api.entrar(u, s);
          setEnviando(false);
          if (r.ok) onOk();
          else setErro(r.mensagem ?? 'Erro ao entrar');
        }}
      >
        <div className="c-login-marca"><Marca /></div>
        <h1>{MARCA.sistema}</h1>
        <p className="c-muted">Acesso do conferente</p>
        <label>Usuário<input className="c-input" value={u} onChange={(e) => setU(e.target.value)} autoFocus autoComplete="username" /></label>
        <label>Senha<input className="c-input" type="password" value={s} onChange={(e) => setS(e.target.value)} autoComplete="current-password" /></label>
        {erro && <p className="c-erro">{erro}</p>}
        <button className="c-btn c-btn-primario" disabled={enviando || !u || !s}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ fila de conferência

function Fila({ api }: { api: ConferenciaApi }) {
  const [filtro, setFiltro] = useState<'pendente' | 'todos'>('pendente');
  const [itens, setItens] = useState<Abastecimento[] | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async (manterSel?: number | null) => {
    setErro(null);
    try {
      const l = await api.fila(filtro);
      // pendentes com alerta grave primeiro; dentro do grupo, o mais antigo primeiro
      const peso = (a: Abastecimento) => (a.status !== 'pendente' ? 3 : a.alertas.some((x) => ALERTAS[x]?.grave) ? 0 : a.alertas.length ? 1 : 2);
      l.sort((a, b) => peso(a) - peso(b) || (a.status === 'pendente' ? a.data_hora.localeCompare(b.data_hora) : b.data_hora.localeCompare(a.data_hora)));
      setItens(l);
      setSelId((atual) => {
        const alvo = manterSel !== undefined ? manterSel : atual;
        return alvo && l.some((x) => x.id === alvo) ? alvo : l[0]?.id ?? null;
      });
    } catch (e) {
      setErro(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? 'Erro ao carregar'));
      setItens([]);
    }
  }, [api, filtro]);

  useEffect(() => { carregar(); }, [carregar]);

  const sel = itens?.find((x) => x.id === selId) ?? null;
  const pendentes = itens?.filter((x) => x.status === 'pendente').length ?? 0;

  const proximo = async () => {
    const idx = itens?.findIndex((x) => x.id === selId) ?? -1;
    const prox = itens?.slice(idx + 1).find((x) => x.status === 'pendente') ?? itens?.find((x) => x.status === 'pendente' && x.id !== selId);
    await carregar(prox?.id ?? null);
  };

  return (
    <div className="c-fila">
      <aside className="c-lista">
        <div className="c-lista-topo">
          <div className="c-seg">
            <button className={filtro === 'pendente' ? 'ativo' : ''} onClick={() => setFiltro('pendente')}>Pendentes {filtro === 'pendente' && itens ? `(${pendentes})` : ''}</button>
            <button className={filtro === 'todos' ? 'ativo' : ''} onClick={() => setFiltro('todos')}>Todos</button>
          </div>
          <button className="c-btn c-btn-fantasma" onClick={() => carregar()} title="Atualizar">↻</button>
        </div>
        {erro && <p className="c-erro">{erro}</p>}
        {!itens && <p className="c-muted c-pad">Carregando…</p>}
        {itens?.length === 0 && !erro && <p className="c-muted c-pad">Nada pendente. 🎉</p>}
        <ul>
          {itens?.map((a) => {
            const grave = a.alertas.some((x) => ALERTAS[x]?.grave);
            return (
              <li key={a.id}>
                <button className={`c-item ${a.id === selId ? 'c-item-sel' : ''}`} onClick={() => setSelId(a.id)}>
                  <span className={`c-item-barra ${a.status !== 'pendente' ? `st-${a.status}` : grave ? 'st-grave' : a.alertas.length ? 'st-leve' : 'st-ok'}`} />
                  <span className="c-item-corpo">
                    <span className="c-item-l1"><b>{placaFmt(a.placa)}</b><span>{reais(a.valor_informado, 0)}</span></span>
                    <span className="c-item-l2">{a.motorista_nome.split(' ').slice(0, 2).join(' ')} · {dataHora(a.data_hora)}</span>
                    <span className="c-item-l3">
                      {a.status !== 'pendente' ? <span className={`c-st c-st-${a.status}`}>{NOME_STATUS[a.status]}</span>
                        : a.alertas.length ? <span className={grave ? 'c-txt-grave' : 'c-txt-leve'}>⚠ {a.alertas.length} alerta(s)</span>
                        : <span className="c-txt-ok">Sem alertas</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="c-detalhe">
        {sel ? <Detalhe key={sel.id} api={api} a={sel} onFeito={proximo} /> : <div className="c-vazio"><p>Selecione um abastecimento.</p></div>}
      </section>
    </div>
  );
}

function Detalhe({ api, a, onFeito }: { api: ConferenciaApi; a: Abastecimento; onFeito: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const [litros, setLitros] = useState(a.litros != null ? String(a.litros).replace('.', ',') : '');
  const [valor, setValor] = useState(a.valor != null ? String(a.valor).replace('.', ',') : '');
  const [obs, setObs] = useState('');
  const [kmAnt, setKmAnt] = useState<number | null | undefined>(undefined);
  const [acao, setAcao] = useState<null | 'correcao' | 'recusado'>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const editavel = a.status === 'pendente';

  useEffect(() => {
    api.fotoUrl(a.foto_path).then(setUrl);
    api.kmAnteriorAprovado(a.veiculo_id, a.data_hora).then(setKmAnt);
  }, [api, a]);

  const l = dec(litros);
  const v = dec(valor);
  const precoL = l && v ? v / l : null;
  const difPreco = precoL && a.preco_tabela ? ((precoL - a.preco_tabela) / a.preco_tabela) * 100 : null;
  const kml = l && kmAnt && a.km > kmAnt ? (a.km - kmAnt) / l : null;
  const kmlFora = kml != null && ((a.kml_min != null && kml < a.kml_min) || (a.kml_max != null && kml > a.kml_max));
  const difValor = v != null ? v - a.valor_informado : null;
  const difLitros = l != null && a.litros_informado ? l - a.litros_informado : null;

  const executar = async (tipo: 'aprovado' | 'correcao' | 'recusado') => {
    setErro(null);
    if (tipo === 'aprovado' && (!l || !v)) return setErro('Digite os litros e o valor que aparecem na foto.');
    if (tipo !== 'aprovado' && !obs.trim()) return setErro('Escreva o motivo para o motorista.');
    setSalvando(true);
    const r = await api.conferir(a.id, tipo, tipo === 'aprovado' ? l : null, tipo === 'aprovado' ? v : null, obs.trim() || null);
    setSalvando(false);
    if (r.status === 'ok') onFeito();
    else setErro(r.mensagem ?? 'Erro ao salvar');
  };

  return (
    <div className="c-det">
      <div className="c-det-foto">
        {url ? <img src={url} alt="Foto da bomba" onClick={() => setZoom(true)} /> : <div className="c-foto-vazia">Carregando foto…</div>}
        <span className="c-foto-dica">Toque na foto para ampliar</span>
      </div>

      <div className="c-det-dados">
        <div className="c-det-cab">
          <div>
            <h2>{placaFmt(a.placa)} <small>{a.modelo}</small></h2>
            <p className="c-muted">{a.motorista_nome} · {dataHora(a.data_hora)} · #{a.id}</p>
            {a.criado_em && new Date(a.criado_em).getTime() - new Date(a.data_hora).getTime() > 10 * 60000 && (
              <p className="c-offline">Registrado sem internet · chegou ao sistema em {dataHora(a.criado_em)}</p>
            )}
          </div>
          <span className={`c-st c-st-${a.status}`}>{NOME_STATUS[a.status]}</span>
        </div>

        {a.alertas.length > 0 && (
          <ul className="c-alertas">
            {a.alertas.map((x) => <li key={x} className={ALERTAS[x]?.grave ? 'grave' : ''}>⚠ {textoAlerta(x)}</li>)}
          </ul>
        )}

        <dl className="c-grade">
          <div><dt>Posto</dt><dd>{a.posto_nome ?? '—'}{a.posto_cidade && <small> · {a.posto_cidade}</small>}
            <small className="c-bloco">{a.posto_id ? (a.posto_sugerido_gps ? '📍 confirmado pelo GPS' : 'escolhido na lista') : 'informado pelo motorista'}{a.distancia_posto_m != null && ` · celular a ${distancia(a.distancia_posto_m)}`}</small>
            {a.lat != null && <a className="c-link" href={`https://www.google.com/maps?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer">ver no mapa</a>}
          </dd></div>
          <div><dt>Combustível</dt><dd>{NOME_COMBUSTIVEL[a.combustivel]}<small className="c-bloco">tabela: {a.preco_tabela ? reais(a.preco_tabela, 3) + '/L' : 'sem preço'}</small></dd></div>
          <div><dt>KM</dt><dd>{numero(a.km)}<small className="c-bloco">anterior {numero(a.km_anterior)}{a.km_anterior ? ` · rodou ${numero(a.km - a.km_anterior)} km` : ''}</small></dd></div>
          <div><dt>Digitado pelo motorista</dt><dd>{a.litros_informado ? `${numero(a.litros_informado)} L · ` : ''}{reais(a.valor_informado, 0)}<small className="c-bloco">{a.litros_informado ? `≈ ${reais(a.valor_informado / a.litros_informado, 2)}/L · ` : `≈ ${numero(a.litros_estimados, 1)} L pela tabela · `}tanque {a.tanque_litros} L</small></dd></div>
        </dl>

        <div className="c-conf">
          <h3>Leitura da foto</h3>
          <div className="c-conf-campos">
            <label>Litros na bomba
              <input className="c-input c-input-num" inputMode="decimal" placeholder="0,00" value={litros} onChange={(e) => setLitros(e.target.value.replace(/[^0-9,]/g, ''))} disabled={!editavel} />
            </label>
            <label>Valor na bomba (R$)
              <input className="c-input c-input-num" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^0-9,]/g, ''))} disabled={!editavel}
                onKeyDown={(e) => e.key === 'Enter' && executar('aprovado')} />
            </label>
          </div>
          <div className="c-calc">
            <div className={difPreco != null && difPreco > 2 ? 'ruim' : ''}><span>Preço/litro</span><b>{precoL ? reais(precoL, 3) : '—'}</b>
              {difPreco != null && <small>{difPreco > 0 ? '+' : ''}{numero(difPreco, 1)}% da tabela</small>}</div>
            <div className={kmlFora ? 'ruim' : ''}><span>Consumo</span><b>{kml ? `${numero(kml, 2)} km/l` : '—'}</b>
              <small>{kmAnt === null ? 'sem abastecimento aprovado anterior' : a.kml_min ? `faixa ${numero(a.kml_min, 1)}–${numero(a.kml_max, 1)}` : ''}</small></div>
            <div className={(difValor != null && Math.abs(difValor) > 1.5) || (difLitros != null && Math.abs(difLitros) > 1.5) ? 'ruim' : ''}><span>Diferença do digitado</span><b>{difValor != null ? reais(difValor) : '—'}</b><small>{difLitros != null ? `${difLitros > 0 ? '+' : ''}${numero(difLitros, 2)} L · ` : ''}motorista arredonda para baixo</small></div>
            <div className={l && l > a.tanque_litros ? 'ruim' : ''}><span>Tanque</span><b>{l ? `${numero((l / a.tanque_litros) * 100, 0)}%` : '—'}</b><small>dos {a.tanque_litros} L</small></div>
          </div>
        </div>

        {editavel ? (
          <>
            {acao && (
              <label className="c-obs">Motivo {acao === 'correcao' ? '(vai para o motorista corrigir)' : 'da recusa'}
                <textarea className="c-input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} autoFocus
                  placeholder={acao === 'correcao' ? 'Ex.: Foto sem os litros visíveis. Tire outra foto.' : 'Ex.: Abastecimento não reconhecido.'} />
              </label>
            )}
            {erro && <p className="c-erro">{erro}</p>}
            <div className="c-acoes">
              {acao ? (
                <>
                  <button className="c-btn" onClick={() => { setAcao(null); setObs(''); }}>Cancelar</button>
                  <button className={`c-btn ${acao === 'recusado' ? 'c-btn-perigo' : 'c-btn-alerta'}`} disabled={salvando} onClick={() => executar(acao)}>
                    {acao === 'correcao' ? 'Enviar pedido de correção' : 'Confirmar recusa'}
                  </button>
                </>
              ) : (
                <>
                  <button className="c-btn c-btn-perigo-sutil" onClick={() => setAcao('recusado')}>Recusar</button>
                  <button className="c-btn c-btn-alerta-sutil" onClick={() => setAcao('correcao')}>Pedir correção</button>
                  <button className="c-btn c-btn-primario" disabled={salvando || !l || !v} onClick={() => executar('aprovado')}>
                    {salvando ? 'Salvando…' : 'OK, aprovar'}
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <p className="c-muted">Conferido em {dataHora(a.conferido_em)}{a.obs_conferente && ` · “${a.obs_conferente}”`}</p>
        )}
      </div>

      {zoom && url && (
        <div className="c-zoom" onClick={() => setZoom(false)}>
          <img src={url} alt="Foto da bomba ampliada" />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ multas

function Multas({ api }: { api: ConferenciaApi }) {
  const [placa, setPlaca] = useState('');
  const [quando, setQuando] = useState('');
  const [r, setR] = useState<QuemDirigia | null>(null);
  const [buscando, setBuscando] = useState(false);
  return (
    <div className="c-pagina">
      <h2>Quem dirigia o veículo?</h2>
      <p className="c-muted">Informe a placa e a data/hora da multa (como está na notificação). O sistema consulta o histórico de vínculos motorista × veículo.</p>
      <form className="c-form-linha" onSubmit={async (e) => {
        e.preventDefault();
        setBuscando(true);
        setR(await api.quemDirigia(placa, new Date(quando).toISOString()));
        setBuscando(false);
      }}>
        <label>Placa<input className="c-input" value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} placeholder="ABC1D23" /></label>
        <label>Data e hora da infração<input className="c-input" type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></label>
        <button className="c-btn c-btn-primario" disabled={!placa || !quando || buscando}>{buscando ? 'Buscando…' : 'Consultar'}</button>
      </form>
      {r && (r.status !== 'ok' ? <p className="c-erro">{r.mensagem}</p> : (
        <div className="c-resultado">
          {r.vinculo ? (
            <div className="c-cartao-mot">
              <span className="c-muted">Vinculado ao veículo nesse momento</span>
              <h3>{r.vinculo.motorista}</h3>
              <p>CPF {r.vinculo.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')}{r.vinculo.telefone && ` · ${r.vinculo.telefone}`}</p>
              <p className="c-muted">Vínculo de {dataHora(r.vinculo.inicio)} até {r.vinculo.fim ? dataHora(r.vinculo.fim) : 'hoje'}</p>
            </div>
          ) : <p className="c-erro">Nenhum motorista vinculado à placa nesse momento.</p>}
          {r.abastecimentos_proximos.length > 0 && (
            <>
              <h4>Abastecimentos do veículo 48 h antes e depois (reforço)</h4>
              <table className="c-tabela"><thead><tr><th>Data/hora</th><th>Motorista</th><th>KM</th></tr></thead>
                <tbody>{r.abastecimentos_proximos.map((x, i) => <tr key={i}><td>{dataHora(x.data_hora)}</td><td>{x.motorista}</td><td>{numero(x.km)}</td></tr>)}</tbody></table>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ eventos

function Eventos({ api }: { api: ConferenciaApi }) {
  const [l, setL] = useState<Evento[] | null>(null);
  useEffect(() => { api.eventos().then(setL); }, [api]);
  const txt = (e: Evento) =>
    e.tipo === 'celular_ativado' ? `ativou o acesso em um celular${e.detalhe.desligou_anterior ? ' (o celular anterior foi desconectado)' : ''}`
      : e.tipo === 'troca_veiculo' ? `assumiu o veículo ${e.placa ? placaFmt(e.placa) : ''}${e.detalhe.motorista_anterior ? ' (estava com outro motorista)' : ''}` : e.tipo;
  return (
    <div className="c-pagina">
      <h2>Celulares ativados e trocas de veículo</h2>
      <p className="c-muted">Acompanhe aqui quem ativou um celular novo (para pegar uso no nome de outra pessoa) e as trocas de veículo.</p>
      {!l ? <p className="c-muted">Carregando…</p> : (
        <ul className="c-eventos">
          {l.map((e) => (
            <li key={e.id}><span className={`c-ev-ico ev-${e.tipo}`}>{e.tipo === 'celular_ativado' ? '📱' : '🔁'}</span>
              <div><b>{e.motorista ?? '—'}</b> {txt(e)}<small>{dataHora(e.criado_em)}</small></div></li>
          ))}
          {l.length === 0 && <li className="c-muted">Nenhum evento ainda.</li>}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ cadastros

type Campo = { k: string; t: string; tipo?: 'texto' | 'numero' | 'data' | 'bool' | 'select' | 'posto'; op?: [string, string][]; obrig?: boolean; dica?: string; lista?: boolean };

const COMB_OP = Object.entries(NOME_COMBUSTIVEL) as [string, string][];
const CADASTROS: Record<TabelaCadastro, { titulo: string; campos: Campo[] }> = {
  comb_motoristas: {
    titulo: 'Motoristas',
    campos: [
      { k: 'nome', t: 'Nome completo', obrig: true, lista: true },
      { k: 'cpf', t: 'CPF (só números)', obrig: true, dica: '11 dígitos', lista: true },
      { k: 'telefone', t: 'WhatsApp', lista: true },
      { k: 'cnh_validade', t: 'Validade da CNH', tipo: 'data', lista: true },
      { k: 'ativo', t: 'Ativo', tipo: 'bool', lista: true },
    ],
  },
  comb_veiculos: {
    titulo: 'Veículos',
    campos: [
      { k: 'placa', t: 'Placa', obrig: true, dica: 'ABC1D23', lista: true },
      { k: 'modelo', t: 'Modelo', obrig: true, lista: true },
      { k: 'combustivel', t: 'Combustível', tipo: 'select', op: COMB_OP, obrig: true, lista: true },
      { k: 'tanque_litros', t: 'Tanque (L)', tipo: 'numero', obrig: true, lista: true },
      { k: 'kml_min', t: 'km/l mínimo', tipo: 'numero' },
      { k: 'kml_max', t: 'km/l máximo', tipo: 'numero' },
      { k: 'km_atual', t: 'KM atual', tipo: 'numero', lista: true },
      { k: 'centro_custo', t: 'Centro de custo', lista: true },
      { k: 'ativo', t: 'Ativo', tipo: 'bool', lista: true },
    ],
  },
  comb_postos: {
    titulo: 'Postos',
    campos: [
      { k: 'nome', t: 'Nome', obrig: true, lista: true },
      { k: 'cnpj', t: 'CNPJ', lista: true },
      { k: 'cidade', t: 'Cidade', lista: true },
      { k: 'lat', t: 'Latitude', tipo: 'numero', dica: 'Cole o link do Google Maps no campo ao lado ou digite' },
      { k: 'lng', t: 'Longitude', tipo: 'numero' },
      { k: 'raio_m', t: 'Raio (m)', tipo: 'numero', lista: true },
      { k: 'ativo', t: 'Ativo', tipo: 'bool', lista: true },
    ],
  },
  comb_precos: {
    titulo: 'Preços',
    campos: [
      { k: 'posto_id', t: 'Posto', tipo: 'posto', obrig: true, lista: true },
      { k: 'combustivel', t: 'Combustível', tipo: 'select', op: COMB_OP, obrig: true, lista: true },
      { k: 'preco', t: 'Preço por litro (R$)', tipo: 'numero', obrig: true, lista: true },
      { k: 'vigente_desde', t: 'Vale a partir de', tipo: 'data', obrig: true, lista: true },
    ],
  },
};

function Cadastros({ api }: { api: ConferenciaApi }) {
  const [tab, setTab] = useState<TabelaCadastro>('comb_motoristas');
  const [linhas, setLinhas] = useState<Record<string, unknown>[] | null>(null);
  const [postos, setPostos] = useState<Record<string, unknown>[]>([]);
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const cfg = CADASTROS[tab];

  const carregar = useCallback(async () => {
    setLinhas(null);
    setErro(null);
    try {
      setLinhas(await api.listar(tab));
      if (tab === 'comb_precos') setPostos(await api.listar('comb_postos'));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar');
      setLinhas([]);
    }
  }, [api, tab]);
  useEffect(() => { carregar(); setEdit(null); setBusca(''); }, [carregar]);

  const filtradas = useMemo(() => (linhas ?? []).filter((l) => !busca || JSON.stringify(l).toLowerCase().includes(busca.toLowerCase())), [linhas, busca]);

  const salvar = async () => {
    if (!edit) return;
    setErro(null);
    const linha: Record<string, unknown> = { ...edit };
    for (const c of cfg.campos) {
      let v = linha[c.k];
      if (c.obrig && (v === '' || v == null)) return setErro(`Preencha: ${c.t}`);
      if (c.tipo === 'numero') v = v === '' || v == null ? null : Number(String(v).replace(',', '.'));
      if (c.k === 'cpf') v = String(v ?? '').replace(/\D/g, '');
      if (c.k === 'placa') v = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (v === '') v = null;
      linha[c.k] = v;
    }
    const r = await api.salvar(tab, linha);
    if (!r.ok) return setErro(r.mensagem ?? 'Erro ao salvar');
    setEdit(null);
    carregar();
  };

  const mostrar = (l: Record<string, unknown>, c: Campo) => {
    const v = l[c.k];
    if (c.tipo === 'bool') return v ? 'Sim' : 'Não';
    if (c.tipo === 'select') return c.op?.find((o) => o[0] === v)?.[1] ?? String(v ?? '');
    if (c.tipo === 'posto') return (l.posto as { nome?: string } | null)?.nome ?? '';
    if (c.k === 'preco') return reais(Number(v), 3);
    if (c.k === 'placa') return placaFmt(String(v));
    if (c.tipo === 'data' && v) return new Date(String(v) + 'T12:00').toLocaleDateString('pt-BR');
    return v == null ? '' : String(v);
  };

  return (
    <div className="c-pagina">
      <div className="c-cad-topo">
        <div className="c-seg">
          {(Object.keys(CADASTROS) as TabelaCadastro[]).map((k) => (
            <button key={k} className={tab === k ? 'ativo' : ''} onClick={() => setTab(k)}>{CADASTROS[k].titulo}</button>
          ))}
        </div>
        <input className="c-input c-busca" placeholder="Buscar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className="c-btn c-btn-primario" onClick={() => setEdit(tab === 'comb_precos' ? { vigente_desde: new Date().toISOString().slice(0, 10) } : { ativo: true, raio_m: 300 })}>+ Novo</button>
      </div>

      {edit && (
        <div className="c-form-cad">
          <h3>{edit.id ? 'Editar' : 'Novo'} — {cfg.titulo.toLowerCase().replace(/s$/, '')}</h3>
          <div className="c-form-grade">
            {cfg.campos.map((c) => (
              <label key={c.k} className={c.tipo === 'bool' ? 'c-check' : ''}>
                {c.tipo === 'bool' ? (
                  <><input type="checkbox" checked={!!edit[c.k]} onChange={(e) => setEdit({ ...edit, [c.k]: e.target.checked })} /> {c.t}</>
                ) : (
                  <>
                    {c.t}{c.obrig && ' *'}
                    {c.tipo === 'select' || c.tipo === 'posto' ? (
                      <select className="c-input" value={String(edit[c.k] ?? '')} onChange={(e) => setEdit({ ...edit, [c.k]: e.target.value })}>
                        <option value="">Selecione…</option>
                        {(c.tipo === 'posto' ? postos.map((p) => [String(p.id), String(p.nome)] as [string, string]) : c.op!).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                      </select>
                    ) : (
                      <input
                        className="c-input"
                        type={c.tipo === 'data' ? 'date' : 'text'}
                        inputMode={c.tipo === 'numero' ? 'decimal' : undefined}
                        value={String(edit[c.k] ?? '')}
                        placeholder={c.dica}
                        onChange={(e) => {
                          const val = e.target.value;
                          // colar link do Google Maps no campo latitude preenche lat/lng
                          const m = c.k === 'lat' && val.match(/(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
                          if (m) setEdit({ ...edit, lat: m[1], lng: m[2] });
                          else setEdit({ ...edit, [c.k]: val });
                        }}
                      />
                    )}
                  </>
                )}
              </label>
            ))}
          </div>
          {erro && <p className="c-erro">{erro}</p>}
          <div className="c-acoes">
            <button className="c-btn" onClick={() => { setEdit(null); setErro(null); }}>Cancelar</button>
            <button className="c-btn c-btn-primario" onClick={salvar}>Salvar</button>
          </div>
        </div>
      )}

      {erro && !edit && <p className="c-erro">{erro}</p>}
      {!linhas ? <p className="c-muted">Carregando…</p> : (
        <div className="c-tabela-wrap">
          <table className="c-tabela">
            <thead><tr>{cfg.campos.filter((c) => c.lista).map((c) => <th key={c.k}>{c.t.replace(/ \(.*\)/, '')}</th>)}<th /></tr></thead>
            <tbody>
              {filtradas.map((l) => (
                <tr key={String(l.id)}>
                  {cfg.campos.filter((c) => c.lista).map((c) => <td key={c.k}>{mostrar(l, c)}</td>)}
                  <td><button className="c-link" onClick={() => { setEdit({ ...l }); setErro(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Editar</button></td>
                </tr>
              ))}
              {filtradas.length === 0 && <tr><td colSpan={9} className="c-muted">Nenhum cadastro.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'comb_precos' && <p className="c-muted">Preço novo não apaga o antigo: cada abastecimento usa o preço vigente na data dele.</p>}
    </div>
  );
}
