'use client';
// Erros do Supabase viram mensagens claras na tela (em vez de "Erro ao carregar").
const erroClaro = (e: { message?: string; code?: string } | null) => {
  const m = e?.message ?? 'Erro desconhecido';
  if (/permission denied/i.test(m)) return new Error('Sem permissão no banco. Rode o bloco 6 (permissões) no SQL Editor do Supabase.');
  if (/Failed to fetch|NetworkError/i.test(m)) return new Error('Sem conexão com o servidor. Verifique a internet.');
  if (/JWT|token/i.test(m)) return new Error('Sua sessão expirou. Clique em Sair e entre de novo.');
  return new Error(m);
};
// Conferência: usa o login do Supabase Auth + RLS (só quem está em comb_conferentes enxerga os dados).
import { supabaseBrowser } from '@/lib/supabase/browser';
import type { Abastecimento, ConferenciaApi, Evento, QuemDirigia, TabelaCadastro } from './tipos';

const DOMINIO_INTERNO = 'usuarios.arizona.local'; // login só com o usuário: "carol" → carol@usuarios.arizona.local

export const conferenciaApi: ConferenciaApi = {
  async usuario() {
    const sb = supabaseBrowser();
    const { data } = await sb.auth.getUser();
    if (!data.user) return null;
    const { data: conf } = await sb.rpc('comb_eh_conferente');
    return { email: data.user.email ?? '', conferente: !!conf };
  },

  async entrar(usuario, senha) {
    const email = usuario.includes('@') ? usuario.trim() : `${usuario.trim().toLowerCase()}@${DOMINIO_INTERNO}`;
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email, password: senha });
    return error ? { ok: false, mensagem: 'Usuário ou senha incorretos.' } : { ok: true };
  },

  async sair() {
    await supabaseBrowser().auth.signOut();
  },

  async fila(filtro) {
    let q = supabaseBrowser().from('comb_v_abastecimentos').select('*').order('data_hora', { ascending: false }).limit(300);
    if (filtro === 'pendente') q = q.eq('status', 'pendente');
    const { data, error } = await q;
    if (error) throw erroClaro(error);
    return (data ?? []) as Abastecimento[];
  },

  async fotoUrl(path) {
    const { data } = await supabaseBrowser().storage.from('combustivel-fotos').createSignedUrl(path, 60 * 30);
    return data?.signedUrl ?? null;
  },

  async kmAnteriorAprovado(veiculoId, antesDe) {
    const { data } = await supabaseBrowser()
      .from('comb_abastecimentos')
      .select('km')
      .eq('veiculo_id', veiculoId)
      .eq('status', 'aprovado')
      .lt('data_hora', antesDe)
      .order('data_hora', { ascending: false })
      .limit(1);
    return data?.[0]?.km ?? null;
  },

  async conferir(id, acao, litros, valor, obs) {
    const { data, error } = await supabaseBrowser().rpc('comb_conferir', {
      p_id: id, p_acao: acao, p_litros: litros, p_valor: valor, p_obs: obs,
    });
    if (error) return { status: 'erro', mensagem: erroClaro(error).message };
    return data;
  },

  async quemDirigia(placa, quando) {
    const { data, error } = await supabaseBrowser().rpc('comb_quem_dirigia', { p_placa: placa, p_quando: quando });
    if (error) return { status: 'erro', mensagem: error.message } as QuemDirigia;
    return data as QuemDirigia;
  },

  async eventos() {
    const { data } = await supabaseBrowser()
      .from('comb_eventos')
      .select('id, tipo, criado_em, detalhe, motorista:comb_motoristas(nome), veiculo:comb_veiculos(placa)')
      .order('criado_em', { ascending: false })
      .limit(50);
    return (data ?? []).map((e: Record<string, unknown>) => ({
      id: e.id as number,
      tipo: e.tipo as string,
      criado_em: e.criado_em as string,
      detalhe: (e.detalhe ?? {}) as Record<string, unknown>,
      motorista: (e.motorista as { nome?: string } | null)?.nome ?? null,
      placa: (e.veiculo as { placa?: string } | null)?.placa ?? null,
    })) as Evento[];
  },

  async listar(tabela: TabelaCadastro) {
    const sb = supabaseBrowser();
    const sel = tabela === 'comb_precos' ? '*, posto:comb_postos(nome)' : '*';
    const ordem = tabela === 'comb_veiculos' ? 'placa' : tabela === 'comb_precos' ? 'vigente_desde' : 'nome';
    const { data, error } = await sb.from(tabela).select(sel).order(ordem, { ascending: tabela !== 'comb_precos' });
    if (error) throw erroClaro(error);
    return (data ?? []) as unknown as Record<string, unknown>[];
  },

  async salvar(tabela, linha) {
    const sb = supabaseBrowser();
    const { id, posto, ...resto } = linha as Record<string, unknown>;
    void posto;
    const r = id ? await sb.from(tabela).update(resto).eq('id', id) : await sb.from(tabela).insert(resto);
    if (r.error) {
      const m = r.error.message;
      return { ok: false, mensagem: m.includes('duplicate') ? 'Já existe um cadastro com esse CPF/placa.' : m.includes('check') ? 'Algum campo está fora do formato.' : m };
    }
    return { ok: true };
  },
};
