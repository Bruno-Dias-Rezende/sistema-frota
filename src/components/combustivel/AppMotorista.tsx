'use client';
// App do motorista (web mobile). Recebe a "api" por parâmetro: a real (Supabase) ou a de demonstração.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MotoristaApi, PostoProximo, Sessao, VeiculoLista, NovoAbastecimento } from '@/lib/combustivel/tipos';
import { NOME_COMBUSTIVEL, NOME_STATUS, dataHora, distancia, numero, placaFmt, primeiroNome, reais } from '@/lib/combustivel/tipos';
import { comprimirFoto } from '@/lib/combustivel/foto';
import { filaOffline } from '@/lib/combustivel/fila-offline';
import { MARCA } from '@/lib/marca';
import { agendarEnvioSegundoPlano, ativarOffline, novoIdCliente, postosGuardados, postosOffline, sessaoGuardada } from '@/lib/combustivel/offline';

type SessaoOk = Extract<Sessao, { status: 'ok' }>;
type Tela =
  | { t: 'carregando' }
  | { t: 'login' }
  | { t: 'inicio' }
  | { t: 'veiculos' }
  | { t: 'abastecer' }
  | { t: 'enviado'; offline: boolean; resumo: Resumo }
  | { t: 'corrigir'; id: number; obs: string | null; km: number; valor: number; litros: number | null };

type Resumo = { placa: string; km: number; litros: number; valor: number; posto: string };

const soDigitos = (s: string, max = 7) => s.replace(/\D/g, '').slice(0, max);

export default function AppMotorista({ api }: { api: MotoristaApi }) {
  const [tela, setTela] = useState<Tela>({ t: 'carregando' });
  const [sessao, setSessao] = useState<SessaoOk | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro' | 'info'; texto: string } | null>(null);
  const [naFila, setNaFila] = useState(0);
  const [online, setOnline] = useState(true);
  const enviandoFila = useRef(false);

  const avisar = useCallback((tipo: 'ok' | 'erro' | 'info', texto: string) => {
    setAviso({ tipo, texto });
    window.setTimeout(() => setAviso(null), 4500);
  }, []);

  const carregar = useCallback(async () => {
    try {
      const s = await api.sessao();
      if (s.status !== 'ok') {
        sessaoGuardada.gravar(null);
        setSessao(null);
        setTela({ t: 'login' });
        return;
      }
      sessaoGuardada.gravar(s);
      setSessao(s);
      setTela(s.veiculo ? { t: 'inicio' } : { t: 'veiculos' });
    } catch {
      // sem internet: usa a cópia guardada no celular para deixar registrar mesmo assim
      const guardada = sessaoGuardada.ler();
      if (guardada) {
        setSessao(guardada);
        setTela(guardada.veiculo ? { t: 'inicio' } : { t: 'veiculos' });
      } else {
        setTela({ t: 'login' });
        avisar('erro', 'Sem conexão. No primeiro acesso é preciso internet.');
      }
    }
  }, [api, avisar]);

  // envia o que ficou guardado sem sinal
  const enviarFila = useCallback(async () => {
    if (enviandoFila.current) return;
    enviandoFila.current = true;
    try {
      const itens = await filaOffline.listar();
      setNaFila(itens.length);
      for (const it of itens) {
        try {
          const r = await api.registrar(it);
          if (r.status === 'ok' || r.status === 'erro') await filaOffline.remover(it.chave!);
          if (r.status === 'ok') avisar('ok', 'Abastecimento guardado no celular foi enviado.');
          if (r.status === 'erro') avisar('erro', `Um registro guardado não foi aceito: ${r.mensagem ?? ''}`);
        } catch {
          break; // ainda sem sinal
        }
      }
      setNaFila((await filaOffline.listar()).length);
    } catch {
      /* IndexedDB indisponível (modo privado): ignora */
    } finally {
      enviandoFila.current = false;
    }
  }, [api, avisar]);

  useEffect(() => {
    carregar();
    enviarFila();
    ativarOffline();
    setOnline(navigator.onLine);
    const on = () => { setOnline(true); enviarFila(); };
    const off = () => setOnline(false);
    const visivel = () => document.visibilityState === 'visible' && navigator.onLine && enviarFila();
    const msgSW = (e: MessageEvent) => e.data?.tipo === 'fila-atualizada' && filaOffline.listar().then((l) => setNaFila(l.length)).catch(() => {});
    const timer = window.setInterval(() => navigator.onLine && enviarFila(), 60000);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', visivel);
    navigator.serviceWorker?.addEventListener('message', msgSW);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', visivel);
      navigator.serviceWorker?.removeEventListener('message', msgSW);
      window.clearInterval(timer);
    };
  }, [carregar, enviarFila]);

  const sair = async () => {
    await api.logout();
    setSessao(null);
    setTela({ t: 'login' });
  };

  return (
    <div className="m-app">
      <header className="m-topo">
        <Marca />
        <span className="m-modulo">Combustível</span>
      </header>

      {aviso && <div className={`m-aviso m-aviso-${aviso.tipo}`} role="status">{aviso.texto}</div>}
      {!online && <div className="m-aviso m-aviso-offline">Sem internet. Você pode registrar normalmente: o envio acontece quando o sinal voltar.</div>}
      {naFila > 0 && (
        <div className="m-aviso m-aviso-fila">
          <span>⏳ <b>{naFila} abastecimento{naFila > 1 ? 's' : ''}</b> aguardando envio. Não apague o app nem limpe o navegador.</span>
          {online && <button className="m-link" onClick={enviarFila}>Enviar agora</button>}
        </div>
      )}

      <main className="m-conteudo">
        {tela.t === 'carregando' && <Carregando texto="Abrindo…" />}
        {tela.t === 'login' && <Login api={api} onOk={carregar} />}
        {tela.t === 'inicio' && sessao && (
          <Inicio
            s={sessao}
            onSim={() => setTela({ t: 'abastecer' })}
            onTrocar={() => setTela({ t: 'veiculos' })}
            onCorrigir={(c) => setTela({ t: 'corrigir', id: c.id, obs: c.obs, km: c.km, valor: c.valor, litros: c.litros })}
            onSair={sair}
          />
        )}
        {tela.t === 'veiculos' && sessao && (
          <Veiculos
            api={api}
            s={sessao}
            onVoltar={sessao.veiculo ? () => setTela({ t: 'inicio' }) : undefined}
            onEscolhido={async () => {
              await carregar();
              setTela({ t: 'abastecer' });
            }}
            onSair={sair}
          />
        )}
        {tela.t === 'abastecer' && sessao?.veiculo && (
          <Abastecer
            api={api}
            s={sessao}
            onCancelar={() => setTela({ t: 'inicio' })}
            onSemSessao={() => setTela({ t: 'login' })}
            onVinculoMudou={async () => {
              avisar('erro', 'Seu vínculo com o veículo mudou. Confirme o veículo.');
              await carregar();
            }}
            onEnviado={(offline, resumo) => {
              setTela({ t: 'enviado', offline, resumo });
              if (offline) {
                filaOffline.listar().then((l) => setNaFila(l.length)).catch(() => {});
                agendarEnvioSegundoPlano();
              }
              else api.sessao().then((s) => s.status === 'ok' && setSessao(s));
            }}
          />
        )}
        {tela.t === 'enviado' && (
          <Enviado offline={tela.offline} resumo={tela.resumo} onOk={() => setTela({ t: 'inicio' })} />
        )}
        {tela.t === 'corrigir' && (
          <Corrigir
            api={api}
            item={tela}
            onVoltar={() => setTela({ t: 'inicio' })}
            onOk={async () => {
              avisar('ok', 'Correção enviada para o conferente.');
              await carregar();
            }}
          />
        )}
      </main>
    </div>
  );
}

// ------------------------------------------------------------------ telas

export function Marca() {
  return MARCA.logo ? (
    <img src={MARCA.logo} alt={MARCA.empresa} className="m-logo" />
  ) : (
    <span className="marca-texto">
      <span className="marca-sigla">{MARCA.sigla}</span>
      <span className="marca-nome">{MARCA.empresa}</span>
    </span>
  );
}

function Carregando({ texto }: { texto: string }) {
  return (
    <div className="m-centro">
      <div className="m-spinner" />
      <p>{texto}</p>
    </div>
  );
}

function Login({ api, onOk }: { api: MotoristaApi; onOk: () => void }) {
  const [cpf4, setCpf4] = useState('');
  const [cpf6, setCpf6] = useState('');
  const [pedir6, setPedir6] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ref6 = useRef<HTMLInputElement>(null);

  const entrar = async () => {
    if (cpf4.length !== 4 || (pedir6 && cpf6.length !== 2)) return;
    setEnviando(true);
    setMsg(null);
    try {
      const r = await api.login(cpf4, pedir6 ? cpf6 : undefined);
      if (r.status === 'ok') return onOk();
      if (r.status === 'mais_digitos') {
        setPedir6(true);
        setTimeout(() => ref6.current?.focus(), 50);
      }
      setMsg(r.mensagem);
    } catch {
      setMsg('Sem conexão. Verifique a internet e tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="m-card m-login">
      <h1>Primeiro acesso</h1>
      <p className="m-sub">Digite os <b>4 primeiros números do seu CPF</b>. Depois disso, este celular fica salvo e você não precisa digitar de novo.</p>
      <label className="m-rotulo" htmlFor="cpf4">CPF (4 primeiros números)</label>
      <div className="m-cpf">
        <input
          id="cpf4"
          className="m-input m-input-cpf"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder="0000"
          value={cpf4}
          onChange={(e) => {
            setCpf4(soDigitos(e.target.value, 4));
            setPedir6(false);
            setCpf6('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && entrar()}
          autoFocus
        />
        <span className="m-cpf-resto">{pedir6 ? '' : '.xxx-xx'}</span>
        {pedir6 && (
          <input
            ref={ref6}
            className="m-input m-input-cpf m-input-cpf6"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="00"
            value={cpf6}
            onChange={(e) => setCpf6(soDigitos(e.target.value, 2))}
            onKeyDown={(e) => e.key === 'Enter' && entrar()}
            aria-label="5º e 6º números do CPF"
          />
        )}
      </div>
      {msg && <p className={pedir6 && !msg.includes('Não') ? 'm-dica' : 'm-erro'}>{msg}</p>}
      <button className="m-btn m-btn-primario" disabled={enviando || cpf4.length !== 4 || (pedir6 && cpf6.length !== 2)} onClick={entrar}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="m-rodape-txt">Problemas para entrar? Fale com o administrativo do {MARCA.empresa}.</p>
    </section>
  );
}

function Inicio({
  s, onSim, onTrocar, onCorrigir, onSair,
}: {
  s: SessaoOk;
  onSim: () => void;
  onTrocar: () => void;
  onCorrigir: (c: SessaoOk['correcoes'][number]) => void;
  onSair: () => void;
}) {
  const v = s.veiculo!;
  return (
    <>
      <div className="m-ola">
        <div>
          <span className="m-ola-txt">Olá,</span>
          <strong>{primeiroNome(s.motorista.nome)}</strong>
        </div>
        <button className="m-link" onClick={onSair}>Não sou eu</button>
      </div>

      {s.motorista.cnh_vencida && <div className="m-faixa m-faixa-erro">Sua CNH consta como vencida. Procure o administrativo.</div>}

      {s.correcoes.map((c) => (
        <button key={c.id} className="m-faixa m-faixa-alerta m-faixa-btn" onClick={() => onCorrigir(c)}>
          <b>Correção pedida</b> no abastecimento de {dataHora(c.data_hora)}
          {c.obs && <span className="m-faixa-obs">“{c.obs}”</span>}
          <span className="m-faixa-acao">Corrigir agora ›</span>
        </button>
      ))}

      <section className="m-card m-pergunta">
        <p className="m-pergunta-txt">Você está no veículo</p>
        <div className="m-placa" aria-label={`Placa ${v.placa}`}>
          <span className="m-placa-faixa">BRASIL</span>
          <span className="m-placa-num">{placaFmt(v.placa)}</span>
        </div>
        <p className="m-veiculo-modelo">{v.modelo} · {NOME_COMBUSTIVEL[v.combustivel]}</p>
        <button className="m-btn m-btn-primario m-btn-grande" onClick={onSim} autoFocus>
          Sim, vou abastecer
        </button>
        <button className="m-btn m-btn-secundario" onClick={onTrocar}>Não, estou em outro veículo</button>
      </section>

      {s.ultimos.length > 0 && (
        <section className="m-card">
          <h2 className="m-h2">Seus últimos abastecimentos</h2>
          <ul className="m-lista-ultimos">
            {s.ultimos.map((u) => (
              <li key={u.id}>
                <div>
                  <b>{dataHora(u.data_hora)}</b> · {placaFmt(u.placa)}
                  <small>{u.posto ?? '—'} · {numero(u.km)} km{u.litros ? ` · ${u.litros} L` : ''}</small>
                </div>
                <div className="m-ult-dir">
                  <b>{reais(u.valor, 0)}</b>
                  <span className={`m-status m-status-${u.status}`}>{NOME_STATUS[u.status]}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Veiculos({
  api, s, onVoltar, onEscolhido, onSair,
}: {
  api: MotoristaApi;
  s: SessaoOk;
  onVoltar?: () => void;
  onEscolhido: () => void;
  onSair: () => void;
}) {
  const [lista, setLista] = useState<VeiculoLista[] | null>(null);
  const [busca, setBusca] = useState('');
  const [confirmar, setConfirmar] = useState<VeiculoLista | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api.veiculos().then((r) => (r.status === 'ok' ? setLista(r.veiculos) : setErro(r.mensagem ?? 'Erro ao carregar'))).catch(() => setErro('Sem internet. Para trocar de veículo é preciso sinal; para abastecer no seu veículo atual, volte e toque em Sim.'));
  }, [api]);

  const filtrada = useMemo(() => {
    const b = busca.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (lista ?? []).filter((v) => !b || v.placa.includes(b) || v.modelo.toUpperCase().includes(busca.toUpperCase()));
  }, [lista, busca]);

  const assumir = async (v: VeiculoLista) => {
    setSalvando(true);
    try {
      const r = await api.assumir(v.id);
      if (r.status === 'ok') onEscolhido();
      else setErro(r.mensagem ?? 'Não foi possível trocar o veículo.');
    } catch {
      setErro('Sem conexão.');
    } finally {
      setSalvando(false);
      setConfirmar(null);
    }
  };

  return (
    <>
      <div className="m-ola">
        <div>
          <span className="m-ola-txt">Olá,</span>
          <strong>{primeiroNome(s.motorista.nome)}</strong>
        </div>
        {onVoltar ? <button className="m-link" onClick={onVoltar}>‹ Voltar</button> : <button className="m-link" onClick={onSair}>Não sou eu</button>}
      </div>
      <section className="m-card">
        <h1 className="m-h1">Em qual veículo você está?</h1>
        {!s.veiculo && <p className="m-sub">Nenhum veículo vinculado a você no momento. Escolha abaixo.</p>}
        <input
          className="m-input m-busca"
          placeholder="Buscar placa ou modelo"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          autoCapitalize="characters"
        />
        {erro && <p className="m-erro">{erro}</p>}
        {!lista && !erro && <Carregando texto="Carregando veículos…" />}
        <ul className="m-lista-veic">
          {filtrada.map((v) => (
            <li key={v.id}>
              <button
                className={`m-veic ${v.meu ? 'm-veic-meu' : ''}`}
                onClick={() => (v.meu ? onEscolhido() : v.motorista_atual ? setConfirmar(v) : assumir(v))}
                disabled={salvando}
              >
                <span className="m-veic-placa">{placaFmt(v.placa)}</span>
                <span className="m-veic-modelo">{v.modelo}</span>
                <span className="m-veic-com">
                  {v.meu ? 'Seu veículo atual' : v.motorista_atual ? `Com ${v.motorista_atual}` : 'Livre'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {confirmar && (
        <div className="m-modal-fundo" onClick={() => setConfirmar(null)}>
          <div className="m-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Assumir {placaFmt(confirmar.placa)}?</h2>
            <p>
              Este veículo está vinculado a <b>{confirmar.motorista_atual}</b>. Ao confirmar, o veículo passa para você
              e {confirmar.motorista_atual} terá que escolher outro veículo no próximo acesso.
            </p>
            <p className="m-dica">A troca fica registrada com data e hora (usada para identificar o condutor em multas).</p>
            <button className="m-btn m-btn-primario" disabled={salvando} onClick={() => assumir(confirmar)}>
              {salvando ? 'Salvando…' : 'Sim, estou neste veículo'}
            </button>
            <button className="m-btn m-btn-secundario" onClick={() => setConfirmar(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </>
  );
}

function Abastecer({
  api, s, onCancelar, onEnviado, onSemSessao, onVinculoMudou,
}: {
  api: MotoristaApi;
  s: SessaoOk;
  onCancelar: () => void;
  onEnviado: (offline: boolean, resumo: Resumo) => void;
  onSemSessao: () => void;
  onVinculoMudou: () => void;
}) {
  const v = s.veiculo!;
  const [km, setKm] = useState('');
  const [valor, setValor] = useState('');
  const [litros, setLitros] = useState('');
  const [gps, setGps] = useState<{ estado: 'buscando' | 'ok' | 'negado' | 'indisponivel'; lat?: number; lng?: number; precisao?: number }>({ estado: 'buscando' });
  const [postos, setPostos] = useState<PostoProximo[] | null>(null);
  const [posto, setPosto] = useState<PostoProximo | null>(null);
  const [sugerido, setSugerido] = useState(false);
  const [escolherPosto, setEscolherPosto] = useState(false);
  const [postosOfflineAtivo, setPostosOffline] = useState(false);
  const [outroPosto, setOutroPosto] = useState<string | null>(null);
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [processandoFoto, setProcessandoFoto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarKm, setConfirmarKm] = useState<string | null>(null);
  const horaInicio = useRef(new Date().toISOString());
  const idCliente = useRef(novoIdCliente());
  const inputFoto = useRef<HTMLInputElement>(null);

  const kmN = Number(km || 0);
  const valorN = Number(valor || 0);
  const litrosN = Number(litros || 0);

  // GPS → postos próximos
  useEffect(() => {
    let vivo = true;
    const aplicar = (lista: PostoProximo[]) => {
      setPostos(lista);
      const perto = lista.find((p) => p.dentro_raio);
      if (perto) {
        setPosto(perto);
        setSugerido(true);
      } else {
        setEscolherPosto(true);
      }
    };
    const buscarPostos = async (lat: number | null, lng: number | null) => {
      try {
        const r = await api.postos(lat, lng);
        if (!vivo) return;
        if (r.status === 'sem_sessao') return onSemSessao();
        if (r.status !== 'ok') throw new Error(r.mensagem);
        postosGuardados.gravar(v.combustivel, r.postos);
        aplicar(r.postos);
      } catch {
        // sem internet: lista guardada no celular, com a distância calculada pelo GPS (que funciona offline)
        if (!vivo) return;
        setPostosOffline(true);
        aplicar(postosOffline(lat, lng) ?? []);
      }
    };
    if (!('geolocation' in navigator)) {
      setGps({ estado: 'indisponivel' });
      buscarPostos(null, null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!vivo) return;
        setGps({ estado: 'ok', lat: p.coords.latitude, lng: p.coords.longitude, precisao: Math.round(p.coords.accuracy) });
        buscarPostos(p.coords.latitude, p.coords.longitude);
      },
      (e) => {
        if (!vivo) return;
        setGps({ estado: e.code === e.PERMISSION_DENIED ? 'negado' : 'indisponivel' });
        buscarPostos(null, null);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
    return () => {
      vivo = false;
    };
  }, [api, onSemSessao, v.combustivel]);

  useEffect(() => () => { if (fotoUrl) URL.revokeObjectURL(fotoUrl); }, [fotoUrl]);

  const precoDigitado = litrosN && valorN ? valorN / litrosN : null;
  const precoEstranho = !!(precoDigitado && posto?.preco && (precoDigitado > posto.preco * 1.08 || precoDigitado < posto.preco * 0.9));
  const kmRodados = kmN && v.km_atual ? kmN - v.km_atual : null;
  const postoOk = !!posto || (outroPosto !== null && outroPosto.trim().length >= 3);
  const pronto = kmN > 0 && litrosN > 0 && valorN > 0 && postoOk && !!foto && !processandoFoto;

  const pegarFoto = async (f: File | undefined) => {
    if (!f) return;
    setProcessandoFoto(true);
    try {
      const b = await comprimirFoto(f);
      setFoto(b);
      setFotoUrl(URL.createObjectURL(b));
    } catch {
      setErro('Não foi possível usar esta foto. Tente de novo.');
    } finally {
      setProcessandoFoto(false);
    }
  };

  const enviar = async (forcar = false) => {
    if (!pronto) return;
    if (!forcar && v.km_atual > 0) {
      if (kmN <= v.km_atual) return setConfirmarKm(`O KM digitado (${numero(kmN)}) é menor ou igual ao último registrado (${numero(v.km_atual)}). Confira o painel.`);
      if (kmN - v.km_atual > 1500) return setConfirmarKm(`Foram ${numero(kmN - v.km_atual)} km desde o último registro (${numero(v.km_atual)}). Está certo?`);
    }
    setConfirmarKm(null);
    setEnviando(true);
    setErro(null);
    const dados: NovoAbastecimento = {
      veiculoId: v.id,
      km: kmN,
      valor: valorN,
      litros: litrosN,
      postoId: posto?.id ?? null,
      postoInformado: posto ? null : outroPosto?.trim() ?? null,
      postoSugeridoGps: sugerido && !!posto,
      lat: gps.lat ?? null,
      lng: gps.lng ?? null,
      precisao: gps.precisao ?? null,
      dataHora: horaInicio.current,
      idCliente: idCliente.current,
      foto: foto!,
    };
    const resumo = { placa: v.placa, km: kmN, litros: litrosN, valor: valorN, posto: posto?.nome ?? outroPosto ?? '' };
    const guardarNoCelular = async () => {
      try {
        await filaOffline.adicionar(dados);
        onEnviado(true, resumo);
      } catch {
        setErro('Sem conexão e não foi possível guardar no celular. Tente de novo.');
      }
    };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await guardarNoCelular();
      setEnviando(false);
      return;
    }
    try {
      const r = await api.registrar(dados);
      if (r.status === 'ok') return onEnviado(false, resumo);
      if (r.status === 'sem_sessao') return onSemSessao();
      if (r.mensagem?.includes('vinculado')) return onVinculoMudou();
      setErro(r.mensagem ?? 'Não foi possível enviar.');
    } catch {
      // sem sinal (ou sinal muito fraco): guarda no celular e envia depois, sem duplicar
      await guardarNoCelular();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <div className="m-veic-barra">
        <button className="m-link" onClick={onCancelar}>‹ Voltar</button>
        <span className="m-veic-barra-placa">{placaFmt(v.placa)}</span>
        <span className="m-veic-barra-comb">{NOME_COMBUSTIVEL[v.combustivel]}</span>
      </div>

      <section className="m-card m-passo">
        <div className="m-passo-n">1</div>
        <label className="m-rotulo" htmlFor="km">KM do painel</label>
        <div className="m-campo-un">
          <input
            id="km"
            className="m-input m-input-num"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="Ex.: 85230"
            value={km ? numero(kmN) : ''}
            onChange={(e) => setKm(soDigitos(e.target.value, 7))}
            autoFocus
          />
          <span className="m-un">km</span>
        </div>
        <p className="m-dica">
          Sem casas decimais. Último registrado: <b>{numero(v.km_atual)} km</b>
          {kmRodados != null && kmRodados > 0 && <> · rodou <b>{numero(kmRodados)} km</b></>}
        </p>
        {kmRodados != null && kmN > 0 && kmRodados <= 0 && <p className="m-erro">KM menor ou igual ao último registro.</p>}
      </section>

      <section className="m-card m-passo">
        <div className="m-passo-n">2</div>
        <label className="m-rotulo" htmlFor="litros">Litros abastecidos</label>
        <div className="m-campo-un">
          <input
            id="litros"
            className="m-input m-input-num"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="Ex.: 52"
            value={litros ? numero(litrosN) : ''}
            onChange={(e) => setLitros(soDigitos(e.target.value, 4))}
          />
          <span className="m-un">L</span>
        </div>
        <p className="m-dica">Como está na bomba, sem casas decimais (52,61 L → <b>52</b>). </p>
      </section>

      <section className="m-card m-passo">
        <div className="m-passo-n">3</div>
        <label className="m-rotulo" htmlFor="valor">Valor pago</label>
        <div className="m-campo-un">
          <span className="m-un m-un-esq">R$</span>
          <input
            id="valor"
            className="m-input m-input-num m-input-valor"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="Ex.: 350"
            value={valor ? numero(valorN) : ''}
            onChange={(e) => setValor(soDigitos(e.target.value, 5))}
          />
        </div>
        <p className="m-dica">
          Só reais, sem centavos (R$ 349,72 → <b>349</b>).
          {precoDigitado && <> Dá cerca de <b>{reais(precoDigitado, 2)}/L</b>{posto?.preco ? <> (tabela do posto {reais(posto.preco, 2)})</> : null}.</>}
        </p>
        {precoEstranho && <p className="m-erro">O preço por litro ficou diferente da tabela do posto. Confira litros e valor na bomba.</p>}
      </section>

      <section className="m-card m-passo">
        <div className="m-passo-n">4</div>
        <span className="m-rotulo">Posto</span>
        {postos === null && <p className="m-dica"><span className="m-spinner m-spinner-p" /> Buscando sua localização…</p>}
        {postosOfflineAtivo && <p className="m-dica">Sem internet: lista de postos guardada no celular.</p>}
        {gps.estado === 'negado' && <p className="m-dica">Localização bloqueada. Escolha o posto na lista (ative o GPS para agilizar da próxima vez).</p>}

        {posto && !escolherPosto && (
          <div className="m-posto-sel">
            <div>
              {sugerido && <span className="m-tag-gps">📍 Pelo GPS</span>}
              <b>{posto.nome}</b>
              <small>{posto.cidade}{posto.distancia_m != null && ` · ${distancia(posto.distancia_m)}`}</small>
            </div>
            <button className="m-link" onClick={() => setEscolherPosto(true)}>Trocar</button>
          </div>
        )}

        {postos && escolherPosto && (
          <ul className="m-lista-postos">
            {postos.map((p) => (
              <li key={p.id}>
                <button
                  className={`m-posto ${posto?.id === p.id ? 'm-posto-ativo' : ''}`}
                  onClick={() => {
                    setPosto(p);
                    setSugerido(p.dentro_raio);
                    setOutroPosto(null);
                    setEscolherPosto(false);
                  }}
                >
                  <span><b>{p.nome}</b><small>{p.cidade}</small></span>
                  <span className="m-posto-dist">{distancia(p.distancia_m)}</span>
                </button>
              </li>
            ))}
            <li>
              <button
                className={`m-posto m-posto-outro ${outroPosto !== null ? 'm-posto-ativo' : ''}`}
                onClick={() => {
                  setPosto(null);
                  setOutroPosto('');
                }}
              >
                <span><b>O posto não está na lista</b><small>Informe nome e cidade</small></span>
              </button>
            </li>
          </ul>
        )}
        {outroPosto !== null && (
          <input
            className="m-input"
            placeholder="Nome do posto e cidade"
            value={outroPosto}
            onChange={(e) => setOutroPosto(e.target.value)}
            autoFocus
          />
        )}
      </section>

      <section className="m-card m-passo">
        <div className="m-passo-n">5</div>
        <span className="m-rotulo">Foto da bomba</span>
        <p className="m-dica">Uma foto mostrando bem os <b>litros</b> e o <b>valor</b> no visor da bomba.</p>
        <input
          ref={inputFoto}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            pegarFoto(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {fotoUrl ? (
          <div className="m-foto">
            <img src={fotoUrl} alt="Foto da bomba" />
            <button className="m-btn m-btn-secundario" onClick={() => inputFoto.current?.click()}>Tirar outra foto</button>
          </div>
        ) : (
          <button className="m-btn m-btn-foto" onClick={() => inputFoto.current?.click()} disabled={processandoFoto}>
            <span className="m-btn-foto-ico">📷</span>
            {processandoFoto ? 'Processando…' : 'Tirar foto da bomba'}
          </button>
        )}
      </section>

      {erro && <p className="m-erro m-erro-bloco">{erro}</p>}

      <div className="m-rodape-fixo">
        <button className="m-btn m-btn-primario m-btn-grande" disabled={!pronto || enviando} onClick={() => enviar(false)}>
          {enviando ? 'Enviando…' : pronto ? 'Enviar abastecimento' : 'Preencha os 5 passos'}
        </button>
      </div>

      {confirmarKm && (
        <div className="m-modal-fundo" onClick={() => setConfirmarKm(null)}>
          <div className="m-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Confira o KM</h2>
            <p>{confirmarKm}</p>
            <button className="m-btn m-btn-primario" onClick={() => setConfirmarKm(null)}>Corrigir o KM</button>
            <button className="m-btn m-btn-secundario" onClick={() => enviar(true)}>Está certo, enviar assim</button>
          </div>
        </div>
      )}
    </>
  );
}

function Enviado({ offline, resumo, onOk }: { offline: boolean; resumo: Resumo; onOk: () => void }) {
  return (
    <section className="m-card m-enviado">
      <div className={`m-check ${offline ? 'm-check-offline' : ''}`}>{offline ? '⏳' : '✓'}</div>
      <h1 className="m-h1">{offline ? 'Guardado no celular' : 'Abastecimento enviado'}</h1>
      <p className="m-sub">
        {offline
          ? 'Você está sem internet. O registro será enviado sozinho assim que o sinal voltar. Não precisa refazer.'
          : 'O conferente vai verificar a foto. Se precisar de correção, aparece aqui no seu acesso.'}
      </p>
      <dl className="m-resumo">
        <dt>Veículo</dt><dd>{placaFmt(resumo.placa)}</dd>
        <dt>KM</dt><dd>{numero(resumo.km)}</dd>
        <dt>Litros</dt><dd>{numero(resumo.litros)} L</dd>
        <dt>Valor</dt><dd>{reais(resumo.valor, 0)}</dd>
        <dt>Posto</dt><dd>{resumo.posto}</dd>
        <dt>Data/hora</dt><dd>{dataHora(new Date().toISOString())}</dd>
      </dl>
      <button className="m-btn m-btn-primario" onClick={onOk}>Concluir</button>
    </section>
  );
}

function Corrigir({
  api, item, onVoltar, onOk,
}: {
  api: MotoristaApi;
  item: { id: number; obs: string | null; km: number; valor: number; litros: number | null };
  onVoltar: () => void;
  onOk: () => void;
}) {
  const [km, setKm] = useState(String(item.km));
  const [valor, setValor] = useState(String(item.valor));
  const [litros, setLitros] = useState(item.litros ? String(item.litros) : '');
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  const enviar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.corrigir(item.id, Number(km), Number(valor), Number(litros), foto);
      if (r.status === 'ok') onOk();
      else setErro(r.mensagem ?? 'Não foi possível enviar.');
    } catch {
      setErro('Sem conexão. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="m-card">
      <button className="m-link" onClick={onVoltar}>‹ Voltar</button>
      <h1 className="m-h1">Corrigir abastecimento</h1>
      {item.obs && <div className="m-faixa m-faixa-alerta">Conferente: “{item.obs}”</div>}
      <label className="m-rotulo">KM do painel</label>
      <input className="m-input m-input-num" inputMode="numeric" value={km ? numero(Number(km)) : ''} onChange={(e) => setKm(soDigitos(e.target.value))} />
      <label className="m-rotulo">Litros (sem casas decimais)</label>
      <input className="m-input m-input-num" inputMode="numeric" value={litros ? numero(Number(litros)) : ''} onChange={(e) => setLitros(soDigitos(e.target.value, 4))} />
      <label className="m-rotulo">Valor pago (R$, sem centavos)</label>
      <input className="m-input m-input-num" inputMode="numeric" value={valor ? numero(Number(valor)) : ''} onChange={(e) => setValor(soDigitos(e.target.value, 5))} />
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const b = await comprimirFoto(f);
          setFoto(b);
          setFotoUrl(URL.createObjectURL(b));
        }}
      />
      {fotoUrl && <div className="m-foto"><img src={fotoUrl} alt="Nova foto" /></div>}
      <button className="m-btn m-btn-secundario" onClick={() => ref.current?.click()}>{foto ? 'Tirar outra foto' : '📷 Tirar nova foto da bomba (opcional)'}</button>
      {erro && <p className="m-erro">{erro}</p>}
      <button className="m-btn m-btn-primario" disabled={enviando || !km || !valor || !litros} onClick={enviar}>
        {enviando ? 'Enviando…' : 'Enviar correção'}
      </button>
    </section>
  );
}
