// Rotas do app do motorista. O celular guarda um token num cookie httpOnly (1 ano).
// Toda regra de negócio está nas funções comb_* do banco; aqui só validamos e repassamos.
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COOKIE = 'arz_comb';
const UM_ANO = 60 * 60 * 24 * 365;
const BUCKET = 'combustivel-fotos';
const FOTO_MAX = 3 * 1024 * 1024;

const ip = (req: NextRequest) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'desconhecido';

const json = (dados: unknown, status = 200) => NextResponse.json(dados, { status, headers: { 'cache-control': 'no-store' } });

async function rpc(nome: string, args: Record<string, unknown>) {
  const { data, error } = await supabaseAdmin().rpc(nome, args);
  if (error) {
    console.error(`[combustivel] ${nome}:`, error.message);
    throw new Error(error.message);
  }
  return data as Record<string, unknown>;
}

async function subirFoto(motoristaId: string, foto: File): Promise<string> {
  if (foto.size > FOTO_MAX) throw new Error('Foto muito grande.');
  if (!/^image\/(jpeg|png|webp)$/.test(foto.type)) throw new Error('Arquivo não é uma foto.');
  const agora = new Date();
  const caminho = `${motoristaId}/${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}/${randomUUID()}.jpg`;
  const { error } = await supabaseAdmin().storage.from(BUCKET).upload(caminho, foto, { contentType: foto.type, upsert: false });
  if (error) throw new Error('Falha ao salvar a foto: ' + error.message);
  return caminho;
}

const apagarFoto = (caminho: string) => supabaseAdmin().storage.from(BUCKET).remove([caminho]).catch(() => {});

export async function POST(req: NextRequest, ctx: { params: Promise<{ acao: string }> }) {
  const { acao } = await ctx.params;
  const token = req.cookies.get(COOKIE)?.value ?? '';

  try {
    switch (acao) {
      case 'login': {
        const { cpf4, cpf6 } = await req.json();
        const r = await rpc('comb_login', {
          p_cpf4: String(cpf4 ?? ''),
          p_cpf6: cpf6 ? String(cpf6) : null,
          p_ip: ip(req),
          p_ua: req.headers.get('user-agent') ?? '',
        });
        const { token: novo, ...resto } = r as { token?: string };
        const res = json(resto);
        if (r.status === 'ok' && novo) {
          res.cookies.set(COOKIE, novo, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: UM_ANO });
        }
        return res;
      }

      case 'logout': {
        if (token) await rpc('comb_logout', { p_token: token });
        const res = json({ status: 'ok' });
        res.cookies.delete(COOKIE);
        return res;
      }

      case 'sessao':
        if (!token) return json({ status: 'sem_sessao' });
        return json(await rpc('comb_sessao', { p_token: token }));

      case 'veiculos':
        return json(await rpc('comb_veiculos_lista', { p_token: token }));

      case 'assumir': {
        const { veiculoId } = await req.json();
        return json(await rpc('comb_assumir_veiculo', { p_token: token, p_veiculo: veiculoId }));
      }

      case 'postos': {
        const { lat, lng } = await req.json();
        const ok = typeof lat === 'number' && typeof lng === 'number';
        return json(await rpc('comb_postos_proximos', { p_token: token, p_lat: ok ? lat : null, p_lng: ok ? lng : null }));
      }

      case 'registrar': {
        const sessao = await rpc('comb_sessao', { p_token: token });
        if (sessao.status !== 'ok') return json({ status: 'sem_sessao' });
        const motoristaId = (sessao.motorista as { id: string }).id;

        const fd = await req.formData();
        const d = JSON.parse(String(fd.get('dados') ?? '{}'));
        const foto = fd.get('foto');
        if (!(foto instanceof File)) return json({ status: 'erro', mensagem: 'A foto da bomba é obrigatória.' });

        const caminho = await subirFoto(motoristaId, foto);
        const r = await rpc('comb_registrar', {
          p_token: token,
          p_veiculo: d.veiculoId,
          p_km: Math.round(Number(d.km)),
          p_valor: Math.round(Number(d.valor)),
          p_litros: Math.round(Number(d.litros)),
          p_posto: d.postoId || null,
          p_posto_informado: d.postoInformado || null,
          p_posto_sugerido_gps: !!d.postoSugeridoGps,
          p_lat: typeof d.lat === 'number' ? d.lat : null,
          p_lng: typeof d.lng === 'number' ? d.lng : null,
          p_precisao: typeof d.precisao === 'number' ? Math.round(d.precisao) : null,
          p_foto_path: caminho,
          p_data_hora: d.dataHora || null,
          p_id_cliente: typeof d.idCliente === 'string' && /^[0-9a-f-]{36}$/i.test(d.idCliente) ? d.idCliente : null,
        });
        if (r.status !== 'ok' || r.duplicado) await apagarFoto(caminho);
        return json(r);
      }

      case 'corrigir': {
        const sessao = await rpc('comb_sessao', { p_token: token });
        if (sessao.status !== 'ok') return json({ status: 'sem_sessao' });
        const motoristaId = (sessao.motorista as { id: string }).id;
        const fd = await req.formData();
        const d = JSON.parse(String(fd.get('dados') ?? '{}'));
        const foto = fd.get('foto');
        const caminho = foto instanceof File ? await subirFoto(motoristaId, foto) : null;
        const r = await rpc('comb_corrigir', {
          p_token: token,
          p_id: Number(d.id),
          p_km: d.km ? Math.round(Number(d.km)) : null,
          p_valor: d.valor ? Math.round(Number(d.valor)) : null,
          p_litros: d.litros ? Math.round(Number(d.litros)) : null,
          p_foto_path: caminho,
        });
        if (r.status !== 'ok' && caminho) await apagarFoto(caminho);
        return json(r);
      }

      default:
        return json({ status: 'erro', mensagem: 'Ação desconhecida.' }, 404);
    }
  } catch (e) {
    return json({ status: 'erro', mensagem: e instanceof Error ? e.message : 'Erro inesperado.' }, 500);
  }
}
