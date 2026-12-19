// Tipos e textos compartilhados do módulo Combustível

export type Combustivel = 'diesel_s10' | 'diesel_s500' | 'gasolina' | 'etanol';

export const NOME_COMBUSTIVEL: Record<Combustivel, string> = {
  diesel_s10: 'Diesel S10',
  diesel_s500: 'Diesel S500',
  gasolina: 'Gasolina',
  etanol: 'Etanol',
};

export type VeiculoVinculado = {
  id: string;
  placa: string;
  modelo: string;
  combustivel: Combustivel;
  km_atual: number;
  desde: string;
};

export type Sessao =
  | { status: 'sem_sessao' }
  | {
      status: 'ok';
      motorista: { id: string; nome: string; cnh_vencida: boolean };
      veiculo: VeiculoVinculado | null;
      correcoes: { id: number; data_hora: string; km: number; valor: number; litros: number | null; obs: string | null }[];
      ultimos: {
        id: number;
        data_hora: string;
        placa: string;
        km: number;
        valor: number;
        litros: number | null;
        status: StatusAbastecimento;
        posto: string | null;
      }[];
    };

export type LoginResp =
  | { status: 'ok'; motorista: { id: string; nome: string } }
  | { status: 'mais_digitos' | 'nao_encontrado' | 'bloqueado' | 'invalido'; mensagem: string };

export type VeiculoLista = {
  id: string;
  placa: string;
  modelo: string;
  motorista_atual: string | null;
  meu: boolean | null;
};

export type PostoProximo = {
  id: string;
  lat?: number | null;
  lng?: number | null;
  raio_m?: number | null;
  nome: string;
  cidade: string | null;
  distancia_m: number | null;
  dentro_raio: boolean;
  preco: number | null;
};

export type NovoAbastecimento = {
  veiculoId: string;
  km: number;
  valor: number;
  litros: number;
  postoId: string | null;
  postoInformado: string | null;
  postoSugeridoGps: boolean;
  lat: number | null;
  lng: number | null;
  precisao: number | null;
  dataHora: string; // ISO, hora do celular no momento do registro
  idCliente: string; // código único gerado no celular (evita duplicar no reenvio)
  foto: Blob;
};

export type Resp<T = object> = ({ status: 'ok' } & T) | { status: 'erro' | 'sem_sessao'; mensagem?: string };

export interface MotoristaApi {
  sessao(): Promise<Sessao>;
  login(cpf4: string, cpf6?: string): Promise<LoginResp>;
  logout(): Promise<void>;
  veiculos(): Promise<Resp<{ veiculos: VeiculoLista[] }>>;
  assumir(veiculoId: string): Promise<Resp<{ mudou: boolean; tirou_de?: boolean }>>;
  postos(lat: number | null, lng: number | null): Promise<Resp<{ postos: PostoProximo[] }>>;
  registrar(a: NovoAbastecimento): Promise<Resp<{ id: number; alertas: string[]; litros_estimados?: number | null; duplicado?: boolean }>>;
  corrigir(id: number, km: number, valor: number, litros: number, foto: Blob | null): Promise<Resp>;
}

// ---------------------------------------------------------------- conferência

export type StatusAbastecimento = 'pendente' | 'aprovado' | 'correcao' | 'recusado';

export const NOME_STATUS: Record<StatusAbastecimento, string> = {
  pendente: 'Aguardando conferência',
  aprovado: 'Aprovado',
  correcao: 'Correção pedida',
  recusado: 'Recusado',
};

export type Abastecimento = {
  id: number;
  data_hora: string;
  criado_em: string;
  motorista_id: string;
  motorista_nome: string;
  veiculo_id: string;
  placa: string;
  modelo: string;
  tanque_litros: number;
  kml_min: number | null;
  kml_max: number | null;
  combustivel: Combustivel;
  km: number;
  km_anterior: number | null;
  valor_informado: number;
  litros_informado: number | null;
  posto_id: string | null;
  posto_nome: string | null;
  posto_cidade: string | null;
  posto_sugerido_gps: boolean;
  distancia_posto_m: number | null;
  lat: number | null;
  lng: number | null;
  foto_path: string;
  preco_tabela: number | null;
  litros_estimados: number | null;
  status: StatusAbastecimento;
  litros: number | null;
  valor: number | null;
  preco_litro: number | null;
  kml: number | null;
  alertas: string[];
  obs_conferente: string | null;
  conferido_em: string | null;
  historico: unknown[];
};

export type QuemDirigia = Resp<{
  vinculo: { motorista: string; cpf: string; telefone: string | null; inicio: string; fim: string | null } | null;
  abastecimentos_proximos: { data_hora: string; motorista: string; km: number }[];
}>;

export type Evento = {
  id: number;
  tipo: string;
  criado_em: string;
  motorista: string | null;
  placa: string | null;
  detalhe: Record<string, unknown>;
};

export type TabelaCadastro = 'comb_motoristas' | 'comb_veiculos' | 'comb_postos' | 'comb_precos';

export interface ConferenciaApi {
  usuario(): Promise<{ email: string; conferente: boolean } | null>;
  entrar(usuario: string, senha: string): Promise<{ ok: boolean; mensagem?: string }>;
  sair(): Promise<void>;
  fila(filtro: 'pendente' | 'todos'): Promise<Abastecimento[]>;
  fotoUrl(path: string): Promise<string | null>;
  kmAnteriorAprovado(veiculoId: string, antesDe: string): Promise<number | null>;
  conferir(id: number, acao: 'aprovado' | 'correcao' | 'recusado', litros: number | null, valor: number | null, obs: string | null): Promise<Resp<{ preco_litro?: number; kml?: number }>>;
  quemDirigia(placa: string, quando: string): Promise<QuemDirigia>;
  eventos(): Promise<Evento[]>;
  listar(tabela: TabelaCadastro): Promise<Record<string, unknown>[]>;
  salvar(tabela: TabelaCadastro, linha: Record<string, unknown>): Promise<{ ok: boolean; mensagem?: string }>;
}

// ---------------------------------------------------------------- alertas

export const ALERTAS: Record<string, { texto: string; grave: boolean }> = {
  KM_MENOR_QUE_ANTERIOR: { texto: 'KM menor ou igual ao anterior', grave: true },
  KM_SALTO_ALTO: { texto: 'KM muito acima do último abastecimento', grave: true },
  INTERVALO_CURTO: { texto: 'Abasteceu de novo em pouco tempo', grave: true },
  VALOR_ACIMA_TANQUE: { texto: 'Valor maior do que cabe no tanque', grave: true },
  POSTO_FORA_LISTA: { texto: 'Posto não cadastrado', grave: false },
  GPS_LONGE_POSTO: { texto: 'GPS longe do posto escolhido', grave: true },
  SEM_GPS: { texto: 'Sem localização (GPS desligado)', grave: false },
  POSTO_SEM_PRECO: { texto: 'Posto sem preço cadastrado', grave: false },
  VEICULO_TROCADO_HOJE: { texto: 'Assumiu o veículo de outro motorista nas últimas 24 h', grave: false },
  PRECO_DIGITADO_ACIMA_TABELA: { texto: 'Valor ÷ litros digitados acima da tabela do posto', grave: false },
  LITROS_DIFERENTE_DO_DIGITADO: { texto: 'Litros da bomba diferentes do digitado', grave: false },
  CNH_VENCIDA: { texto: 'CNH vencida', grave: true },
  DATA_HORA_SUSPEITA: { texto: 'Data/hora do celular fora do normal', grave: true },
  PRECO_ACIMA_TABELA: { texto: 'Preço por litro acima da tabela do posto', grave: true },
  LITROS_ACIMA_TANQUE: { texto: 'Litros acima da capacidade do tanque', grave: true },
  VALOR_DIFERENTE_DO_DIGITADO: { texto: 'Valor da bomba diferente do digitado', grave: false },
  KML_FORA_DA_FAIXA: { texto: 'Consumo (km/l) fora da faixa do veículo', grave: true },
};

export const textoAlerta = (c: string) => ALERTAS[c]?.texto ?? c;

// ---------------------------------------------------------------- formatação

export const reais = (v: number | null | undefined, casas = 2) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });

export const numero = (v: number | null | undefined, casas = 0) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

export const dataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Belem' }) : '—';

export const placaFmt = (p: string) => (p.length === 7 ? `${p.slice(0, 3)}-${p.slice(3)}` : p);

export const primeiroNome = (n: string) => n.split(' ')[0];

export const distancia = (m: number | null) =>
  m == null ? '' : m < 1000 ? `${m} m` : `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
