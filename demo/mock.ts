// Banco simulado em memória para a DEMONSTRAÇÃO (mesmas regras das funções comb_* do Supabase, simplificadas).
import type {
  Abastecimento, Combustivel, ConferenciaApi, Evento, MotoristaApi, NovoAbastecimento, PostoProximo, Sessao, StatusAbastecimento, TabelaCadastro,
} from '../src/lib/combustivel/tipos';

type Mot = { id: string; nome: string; cpf: string; telefone: string; cnh_validade: string; ativo: boolean };
type Vei = { id: string; placa: string; modelo: string; combustivel: Combustivel; tanque_litros: number; kml_min: number; kml_max: number; km_atual: number; centro_custo: string; ativo: boolean };
type Pos = { id: string; nome: string; cnpj: string; cidade: string; lat: number; lng: number; raio_m: number; ativo: boolean };
type Pre = { id: string; posto_id: string; combustivel: Combustivel; preco: number; vigente_desde: string };
type Hist = { veiculo_id: string; motorista_id: string; inicio: string; fim: string | null };
type Ab = Omit<Abastecimento, 'motorista_nome' | 'placa' | 'modelo' | 'tanque_litros' | 'kml_min' | 'kml_max' | 'posto_nome' | 'posto_cidade'> & { posto_informado: string | null };

const espera = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);
const horasAtras = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();

// ------------------------------------------------------------------ foto simulada da bomba
export function fotoBomba(litros: number, valor: number, preco: number): string {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 1200;
  const g = c.getContext('2d')!;
  const fundo = g.createLinearGradient(0, 0, 0, 1200);
  fundo.addColorStop(0, '#5b6470'); fundo.addColorStop(1, '#2a2f36');
  g.fillStyle = fundo; g.fillRect(0, 0, 900, 1200);
  g.fillStyle = '#d9dde2'; g.fillRect(110, 120, 680, 960);
  g.fillStyle = '#c62828'; g.fillRect(110, 120, 680, 110);
  g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText('POSTO', 450, 196);
  const visor = (y: number, rotulo: string, txt: string) => {
    g.fillStyle = '#20252b'; g.fillRect(170, y, 560, 170);
    g.fillStyle = '#9fd36b'; g.font = 'bold 110px monospace'; g.textAlign = 'right'; g.fillText(txt, 700, y + 130);
    g.fillStyle = '#20252b'; g.font = 'bold 34px sans-serif'; g.textAlign = 'left'; g.fillText(rotulo, 175, y - 14);
  };
  visor(320, 'TOTAL A PAGAR  R$', valor.toFixed(2).replace('.', ','));
  visor(580, 'LITROS', litros.toFixed(2).replace('.', ','));
  visor(840, 'PREÇO/LITRO  R$', preco.toFixed(3).replace('.', ','));
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(560, 1140, 340, 60);
  g.fillStyle = '#fff'; g.font = '600 26px sans-serif'; g.textAlign = 'left';
  g.fillText(new Date().toLocaleString('pt-BR').slice(0, 17), 580, 1180);
  return c.toDataURL('image/jpeg', 0.8);
}

// ------------------------------------------------------------------ dados iniciais
const motoristas: Mot[] = [
  { id: 'm1', nome: 'João Batista Silva', cpf: '12345678901', telefone: '96991110001', cnh_validade: '2028-05-10', ativo: true },
  { id: 'm2', nome: 'Pedro Henrique Costa', cpf: '98765432100', telefone: '96991110002', cnh_validade: '2027-11-30', ativo: true },
  { id: 'm3', nome: 'Carlos Souza Lima', cpf: '12349988776', telefone: '96991110003', cnh_validade: '2026-01-15', ativo: true },
  { id: 'm4', nome: 'Marcos Antônio Reis', cpf: '45678912300', telefone: '96991110004', cnh_validade: '2029-02-01', ativo: true },
  { id: 'm5', nome: 'Rafael Gomes Pinto', cpf: '32165498700', telefone: '96991110005', cnh_validade: '2028-08-20', ativo: true },
];
const veiculos: Vei[] = [
  { id: 'v1', placa: 'QLA1A23', modelo: 'Toyota Hilux 2.8', combustivel: 'diesel_s10', tanque_litros: 80, kml_min: 8, kml_max: 11, km_atual: 85230, centro_custo: 'Operação', ativo: true },
  { id: 'v2', placa: 'QLB2B34', modelo: 'Mitsubishi L200 Triton', combustivel: 'diesel_s10', tanque_litros: 75, kml_min: 8, kml_max: 11, km_atual: 64110, centro_custo: 'Operação', ativo: true },
  { id: 'v3', placa: 'QLC3C45', modelo: 'VW Constellation 24.280', combustivel: 'diesel_s10', tanque_litros: 275, kml_min: 2.2, kml_max: 3.2, km_atual: 210400, centro_custo: 'Transporte', ativo: true },
  { id: 'v4', placa: 'QLD4D56', modelo: 'Fiat Strada 1.3', combustivel: 'gasolina', tanque_litros: 55, kml_min: 10, kml_max: 13, km_atual: 31200, centro_custo: 'Administrativo', ativo: true },
  { id: 'v5', placa: 'QLE5E67', modelo: 'Chevrolet S10 2.8', combustivel: 'diesel_s10', tanque_litros: 76, kml_min: 8, kml_max: 11, km_atual: 120870, centro_custo: 'Manutenção', ativo: true },
];
const postos: Pos[] = [
  { id: 'p1', nome: 'Posto Exemplo Centro', cnpj: '00.000.000/0001-01', cidade: 'Macapá', lat: 0.0355, lng: -51.0705, raio_m: 300, ativo: true },
  { id: 'p2', nome: 'Posto Exemplo BR-156 Km 12', cnpj: '00.000.000/0001-02', cidade: 'Macapá', lat: 0.118, lng: -51.105, raio_m: 300, ativo: true },
  { id: 'p3', nome: 'Posto Exemplo Ferreira Gomes', cnpj: '00.000.000/0001-03', cidade: 'Ferreira Gomes', lat: 0.8569, lng: -51.1795, raio_m: 400, ativo: true },
  { id: 'p4', nome: 'Posto Exemplo Tartarugalzinho', cnpj: '00.000.000/0001-04', cidade: 'Tartarugalzinho', lat: 1.5064, lng: -50.9119, raio_m: 400, ativo: true },
];
const precos: Pre[] = postos.flatMap((p, i) => ([
  ['diesel_s10', 6.59], ['diesel_s500', 6.39], ['gasolina', 6.89], ['etanol', 5.49],
] as [Combustivel, number][]).map(([c, v]) => ({ id: uid(), posto_id: p.id, combustivel: c, preco: +(v + (i % 3) * 0.05).toFixed(3), vigente_desde: '2026-11-19' })));

const vinculos = new Map<string, string>([['v1', 'm1'], ['v2', 'm2'], ['v3', 'm4'], ['v5', 'm5']]); // veiculo -> motorista
const historico: Hist[] = [...vinculos].map(([v, m]) => ({ veiculo_id: v, motorista_id: m, inicio: horasAtras(24 * 20), fim: null }));
const eventos: Evento[] = [];
const fotos = new Map<string, string>();
let seqAb = 100;
const idsCliente = new Map<string, number>();

const preco = (posto: string, comb: Combustivel) => precos.filter((p) => p.posto_id === posto && p.combustivel === comb).sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde))[0]?.preco ?? null;

const abastecimentos: Ab[] = [];
function semente(veic: string, mot: string, hAtras: number, km: number, valor: number, posto: string | null, alertas: string[], litrosFoto: number, status: StatusAbastecimento = 'pendente', extra: Partial<Ab> = {}) {
  const v = veiculos.find((x) => x.id === veic)!;
  const pt = posto ? preco(posto, v.combustivel) : null;
  const id = ++seqAb;
  const path = `demo/${id}.jpg`;
  fotos.set(path, '');
  const ab: Ab = {
    id, data_hora: horasAtras(hAtras), criado_em: horasAtras(hAtras), motorista_id: mot, veiculo_id: veic, combustivel: v.combustivel, km, km_anterior: km - Math.round(litrosFoto * 9.3),
    valor_informado: valor, litros_informado: Math.floor(litrosFoto), posto_id: posto, posto_informado: posto ? null : 'Auto Posto Beira Rio - Porto Grande', posto_sugerido_gps: !!posto && !alertas.includes('GPS_LONGE_POSTO'),
    distancia_posto_m: posto ? (alertas.includes('GPS_LONGE_POSTO') ? 4200 : 38) : null, lat: 0.036, lng: -51.07, foto_path: path,
    preco_tabela: pt, litros_estimados: pt ? +(valor / pt).toFixed(2) : null, status, litros: null, valor: null, preco_litro: null, kml: null,
    alertas, obs_conferente: null, conferido_em: null, historico: [], ...extra,
  };
  (ab as Ab & { _litrosFoto: number; _valorFoto: number })._litrosFoto = litrosFoto;
  (ab as Ab & { _valorFoto: number })._valorFoto = +(litrosFoto * (pt ?? 6.7)).toFixed(2);
  abastecimentos.push(ab);
}
semente('v2', 'm2', 30, 63480, 420, 'p2', [], 63.4, 'aprovado', { litros: 63.4, valor: 424.15, preco_litro: 6.69, kml: 9.6, conferido_em: horasAtras(28) });
semente('v3', 'm4', 5, 210400, 1650, 'p3', [], 247.1);
semente('v2', 'm2', 3, 64110, 410, 'p1', [], 61.8);
semente('v5', 'm5', 2, 120870, 650, 'p1', ['VALOR_ACIMA_TANQUE', 'GPS_LONGE_POSTO'], 97.0);
semente('v4', 'm3', 1.5, 31200, 280, null, ['POSTO_FORA_LISTA', 'CNH_VENCIDA'], 40.6, 'pendente', { criado_em: horasAtras(0.3) });

// ------------------------------------------------------------------ motorista
let tokenMotorista: string | null = null;
try { tokenMotorista = localStorage.getItem('demo_motorista'); } catch { /* sem storage */ }
const salvarToken = (m: string | null) => { tokenMotorista = m; try { m ? localStorage.setItem('demo_motorista', m) : localStorage.removeItem('demo_motorista'); } catch { /* */ } };
const evento = (tipo: string, motorista: string, placa: string | null, detalhe: Record<string, unknown> = {}) =>
  eventos.unshift({ id: eventos.length + 1, tipo, criado_em: new Date().toISOString(), motorista: motoristas.find((m) => m.id === motorista)?.nome ?? null, placa, detalhe });

const meuVeiculo = (m: string) => [...vinculos].find(([, mm]) => mm === m)?.[0] ?? null;

export const mockMotorista: MotoristaApi = {
  async sessao(): Promise<Sessao> {
    await espera(200);
    const m = motoristas.find((x) => x.id === tokenMotorista);
    if (!m) return { status: 'sem_sessao' };
    const vid = meuVeiculo(m.id);
    const v = veiculos.find((x) => x.id === vid);
    return {
      status: 'ok',
      motorista: { id: m.id, nome: m.nome, cnh_vencida: m.cnh_validade < new Date().toISOString().slice(0, 10) },
      veiculo: v ? { id: v.id, placa: v.placa, modelo: v.modelo, combustivel: v.combustivel, km_atual: v.km_atual, desde: '' } : null,
      correcoes: abastecimentos.filter((a) => a.motorista_id === m.id && a.status === 'correcao').map((a) => ({ id: a.id, data_hora: a.data_hora, km: a.km, valor: a.valor_informado, litros: a.litros_informado, obs: a.obs_conferente })),
      ultimos: abastecimentos.filter((a) => a.motorista_id === m.id).sort((a, b) => b.data_hora.localeCompare(a.data_hora)).slice(0, 5).map((a) => ({
        id: a.id, data_hora: a.data_hora, placa: veiculos.find((v) => v.id === a.veiculo_id)!.placa, km: a.km, valor: a.valor_informado, litros: a.litros_informado, status: a.status,
        posto: postos.find((p) => p.id === a.posto_id)?.nome ?? a.posto_informado,
      })),
    };
  },
  async login(cpf4, cpf6) {
    await espera(400);
    const l = motoristas.filter((m) => m.ativo && m.cpf.startsWith(cpf4) && (!cpf6 || m.cpf.slice(4, 6) === cpf6));
    if (l.length === 0) return { status: 'nao_encontrado', mensagem: 'CPF não encontrado. Confira os números ou fale com o administrativo.' };
    if (l.length > 1) return { status: 'mais_digitos', mensagem: 'Mais de um motorista com esses números. Digite o 5º e o 6º dígitos do CPF.' };
    salvarToken(l[0].id);
    evento('celular_ativado', l[0].id, null, { desligou_anterior: false });
    return { status: 'ok', motorista: { id: l[0].id, nome: l[0].nome } };
  },
  async logout() { salvarToken(null); },
  async veiculos() {
    await espera(200);
    return {
      status: 'ok',
      veiculos: veiculos.filter((v) => v.ativo).map((v) => {
        const m = vinculos.get(v.id);
        return { id: v.id, placa: v.placa, modelo: v.modelo, motorista_atual: m ? motoristas.find((x) => x.id === m)!.nome.split(' ')[0] : null, meu: m === tokenMotorista };
      }),
    };
  },
  async assumir(veiculoId) {
    await espera(300);
    const eu = tokenMotorista!;
    const agora = new Date().toISOString();
    const outro = vinculos.get(veiculoId);
    if (outro === eu) return { status: 'ok', mudou: false };
    const meuAntigo = meuVeiculo(eu);
    for (const h of historico) if (!h.fim && ((h.veiculo_id === veiculoId) || (h.motorista_id === eu))) h.fim = agora;
    if (meuAntigo) vinculos.delete(meuAntigo);
    vinculos.set(veiculoId, eu);
    historico.push({ veiculo_id: veiculoId, motorista_id: eu, inicio: agora, fim: null });
    evento('troca_veiculo', eu, veiculos.find((v) => v.id === veiculoId)!.placa, { motorista_anterior: outro ?? null });
    return { status: 'ok', mudou: true, tirou_de: !!outro };
  },
  async postos() {
    await espera(600);
    // Na demonstração, simula o celular parado no "Posto Exemplo Centro"
    const v = veiculos.find((x) => x.id === meuVeiculo(tokenMotorista!));
    const dist: Record<string, number> = { p1: 42, p2: 9900, p3: 94000, p4: 168000 };
    return {
      status: 'ok',
      postos: postos.map<PostoProximo>((p) => ({ id: p.id, nome: p.nome, cidade: p.cidade, distancia_m: dist[p.id] ?? null, dentro_raio: (dist[p.id] ?? 1e9) <= p.raio_m, preco: v ? preco(p.id, v.combustivel) : null })),
    };
  },
  async registrar(a: NovoAbastecimento) {
    await espera(700);
    const eu = tokenMotorista!;
    const repetido = idsCliente.get(a.idCliente);
    if (repetido) return { status: 'ok', id: repetido, alertas: [], duplicado: true };
    if (vinculos.get(a.veiculoId) !== eu) return { status: 'erro', mensagem: 'Este veículo não está mais vinculado a você. Confirme o veículo novamente.' };
    const v = veiculos.find((x) => x.id === a.veiculoId)!;
    const ant = abastecimentos.filter((x) => x.veiculo_id === v.id && x.status !== 'recusado').sort((x, y) => y.data_hora.localeCompare(x.data_hora))[0];
    const pt = a.postoId ? preco(a.postoId, v.combustivel) : null;
    const alertas: string[] = [];
    if (!a.postoId) alertas.push('POSTO_FORA_LISTA');
    if (a.lat == null) alertas.push('SEM_GPS');
    const base = Math.max(v.km_atual, ant?.km ?? 0);
    if (a.km <= base) alertas.push('KM_MENOR_QUE_ANTERIOR'); else if (a.km - base > 1500) alertas.push('KM_SALTO_ALTO');
    if (ant && Date.now() - new Date(ant.data_hora).getTime() < 3 * 3600e3) alertas.push('INTERVALO_CURTO');
    if (a.valor > v.tanque_litros * (pt ?? 8) * 1.15) alertas.push('VALOR_ACIMA_TANQUE');
    if (a.litros > v.tanque_litros * 1.05) alertas.push('LITROS_ACIMA_TANQUE');
    if (pt && a.valor / a.litros > pt * 1.05) alertas.push('PRECO_DIGITADO_ACIMA_TABELA');
    const h = historico.find((x) => x.veiculo_id === v.id && x.motorista_id === eu && !x.fim);
    if (h && Date.now() - new Date(h.inicio).getTime() < 24 * 3600e3 && historico.some((x) => x.veiculo_id === v.id && x.motorista_id !== eu && x.fim === h.inicio)) alertas.push('VEICULO_TROCADO_HOJE');
    const id = ++seqAb;
    const path = `demo/${id}.jpg`;
    fotos.set(path, URL.createObjectURL(a.foto));
    abastecimentos.push({
      id, data_hora: a.dataHora || new Date().toISOString(), criado_em: new Date().toISOString(), motorista_id: eu, veiculo_id: v.id, combustivel: v.combustivel, km: a.km, km_anterior: base, valor_informado: a.valor, litros_informado: a.litros,
      posto_id: a.postoId, posto_informado: a.postoInformado, posto_sugerido_gps: a.postoSugeridoGps, distancia_posto_m: a.postoId === 'p1' ? 42 : null,
      lat: a.lat, lng: a.lng, foto_path: path, preco_tabela: pt, litros_estimados: pt ? +(a.valor / pt).toFixed(2) : null, status: 'pendente',
      litros: null, valor: null, preco_litro: null, kml: null, alertas, obs_conferente: null, conferido_em: null, historico: [],
    });
    if (a.km > v.km_atual) v.km_atual = a.km;
    if (a.idCliente) idsCliente.set(a.idCliente, id);
    return { status: 'ok', id, alertas, litros_estimados: pt ? +(a.valor / pt).toFixed(2) : null };
  },
  async corrigir(id, km, valor, litros, foto) {
    await espera(500);
    const a = abastecimentos.find((x) => x.id === id && x.motorista_id === tokenMotorista);
    if (!a || a.status !== 'correcao') return { status: 'erro', mensagem: 'Registro não está aguardando correção.' };
    a.historico.push({ acao: 'corrigido_pelo_motorista', antes: { km: a.km, valor: a.valor_informado } });
    a.km = km; a.valor_informado = valor; a.litros_informado = litros; a.status = 'pendente';
    if (foto) { const p = `demo/${id}-c.jpg`; fotos.set(p, URL.createObjectURL(foto)); a.foto_path = p; }
    return { status: 'ok' };
  },
};

// ------------------------------------------------------------------ conferência
let conferenteLogado = true;

const montar = (a: Ab): Abastecimento => {
  const v = veiculos.find((x) => x.id === a.veiculo_id)!;
  const p = postos.find((x) => x.id === a.posto_id);
  return {
    ...a, motorista_nome: motoristas.find((m) => m.id === a.motorista_id)!.nome, placa: v.placa, modelo: v.modelo, tanque_litros: v.tanque_litros,
    kml_min: v.kml_min, kml_max: v.kml_max, posto_nome: p?.nome ?? a.posto_informado, posto_cidade: p?.cidade ?? null,
  };
};

const tabelas: Record<TabelaCadastro, Record<string, unknown>[]> = {
  comb_motoristas: motoristas as unknown as Record<string, unknown>[],
  comb_veiculos: veiculos as unknown as Record<string, unknown>[],
  comb_postos: postos as unknown as Record<string, unknown>[],
  comb_precos: precos as unknown as Record<string, unknown>[],
};

export const mockConferencia: ConferenciaApi = {
  async usuario() { return conferenteLogado ? { email: 'carolina@demo', conferente: true } : null; },
  async entrar() { conferenteLogado = true; return { ok: true }; },
  async sair() { conferenteLogado = false; },
  async fila(filtro) {
    await espera(200);
    return abastecimentos.filter((a) => filtro === 'todos' || a.status === 'pendente').map(montar);
  },
  async fotoUrl(path) {
    await espera(150);
    let u = fotos.get(path);
    if (!u) {
      const a = abastecimentos.find((x) => x.foto_path === path) as (Ab & { _litrosFoto?: number; _valorFoto?: number }) | undefined;
      if (a) {
        const l = a._litrosFoto ?? 50;
        const pr = a._valorFoto && l ? a._valorFoto / l : 6.7;
        u = fotoBomba(l, a._valorFoto ?? l * pr, pr);
        fotos.set(path, u);
      }
    }
    return u ?? null;
  },
  async kmAnteriorAprovado(veiculoId, antesDe) {
    return abastecimentos.filter((a) => a.veiculo_id === veiculoId && a.status === 'aprovado' && a.data_hora < antesDe).sort((a, b) => b.data_hora.localeCompare(a.data_hora))[0]?.km ?? null;
  },
  async conferir(id, acao, litros, valor, obs) {
    await espera(300);
    const a = abastecimentos.find((x) => x.id === id)!;
    if (a.status !== 'pendente') return { status: 'erro', mensagem: 'Registro não está pendente.' };
    const v = veiculos.find((x) => x.id === a.veiculo_id)!;
    a.status = acao; a.obs_conferente = obs; a.conferido_em = new Date().toISOString();
    if (acao === 'aprovado' && litros && valor) {
      a.litros = litros; a.valor = valor; a.preco_litro = +(valor / litros).toFixed(3);
      if (a.preco_tabela && a.preco_litro > a.preco_tabela * 1.02) a.alertas.push('PRECO_ACIMA_TABELA');
      if (litros > v.tanque_litros * 1.05) a.alertas.push('LITROS_ACIMA_TANQUE');
      if (Math.abs(valor - a.valor_informado) > 1.5) a.alertas.push('VALOR_DIFERENTE_DO_DIGITADO');
      if (a.litros_informado && Math.abs(litros - a.litros_informado) > 1.5) a.alertas.push('LITROS_DIFERENTE_DO_DIGITADO');
      const kmAnt = await this.kmAnteriorAprovado(a.veiculo_id, a.data_hora);
      if (kmAnt && a.km > kmAnt) { a.kml = +((a.km - kmAnt) / litros).toFixed(2); if (a.kml < v.kml_min || a.kml > v.kml_max) a.alertas.push('KML_FORA_DA_FAIXA'); }
    }
    return { status: 'ok' };
  },
  async quemDirigia(placa, quando) {
    await espera(300);
    const v = veiculos.find((x) => x.placa === placa.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (!v) return { status: 'erro', mensagem: 'Placa não cadastrada.' };
    const h = historico.filter((x) => x.veiculo_id === v.id && x.inicio <= quando && (!x.fim || x.fim > quando)).sort((a, b) => b.inicio.localeCompare(a.inicio))[0];
    const m = h && motoristas.find((x) => x.id === h.motorista_id)!;
    const t = new Date(quando).getTime();
    return {
      status: 'ok',
      vinculo: m ? { motorista: m.nome, cpf: m.cpf, telefone: m.telefone, inicio: h!.inicio, fim: h!.fim } : null,
      abastecimentos_proximos: abastecimentos.filter((a) => a.veiculo_id === v.id && Math.abs(new Date(a.data_hora).getTime() - t) < 48 * 3600e3)
        .map((a) => ({ data_hora: a.data_hora, motorista: motoristas.find((x) => x.id === a.motorista_id)!.nome, km: a.km })),
    };
  },
  async eventos() { return [...eventos]; },
  async listar(tabela) {
    await espera(150);
    const l = tabelas[tabela];
    if (tabela === 'comb_precos') return l.map((p) => ({ ...p, posto: { nome: postos.find((x) => x.id === p.posto_id)?.nome } }));
    return [...l];
  },
  async salvar(tabela, linha) {
    await espera(200);
    const l = tabelas[tabela];
    const { posto, ...resto } = linha; void posto;
    if (resto.id) Object.assign(l.find((x) => x.id === resto.id)!, resto);
    else l.push({ ...resto, id: uid() });
    return { ok: true };
  },
};
