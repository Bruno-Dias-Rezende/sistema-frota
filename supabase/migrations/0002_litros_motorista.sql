-- =====================================================================
-- Grupo Arizona — Controle de Combustível
-- 0002 (19/12/2026): o motorista passa a digitar também os LITROS (inteiro).
--   * nova coluna comb_abastecimentos.litros_informado
--   * comb_registrar e comb_corrigir recebem p_litros
--   * alertas novos: LITROS_ACIMA_TANQUE (no envio), PRECO_DIGITADO_ACIMA_TABELA (valor ÷ litros > tabela + 5%)
--     e LITROS_DIFERENTE_DO_DIGITADO (na conferência, diferença > 1,5 L da foto)
-- Rodar UMA vez no SQL Editor, depois do 0001.
-- =====================================================================

alter table comb_abastecimentos add column if not exists litros_informado int check (litros_informado > 0);

-- funções com assinatura nova: remove as antigas
drop function if exists comb_registrar(text,uuid,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz);
drop function if exists comb_corrigir(text,bigint,integer,integer,text);

create or replace function comb_registrar(
  p_token text, p_veiculo uuid, p_km int, p_valor int, p_litros int,
  p_posto uuid, p_posto_informado text, p_posto_sugerido_gps boolean,
  p_lat float8, p_lng float8, p_precisao int, p_foto_path text,
  p_data_hora timestamptz default null)   -- hora em que o motorista registrou (envio offline)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg comb_config; v_mot uuid; v comb_veiculos; p comb_postos;
  v_preco numeric; v_dist int; v_ant record; v_alertas text[] := '{}';
  v_id bigint; v_troca timestamptz; v_quando timestamptz := now();
begin
  select * into cfg from comb_config where id = 1;
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;

  if not exists (select 1 from comb_vinculos where veiculo_id = p_veiculo and motorista_id = v_mot) then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Este veículo não está mais vinculado a você. Confirme o veículo novamente.');
  end if;
  if p_km is null or p_km <= 0 or p_valor is null or p_valor <= 0 or p_litros is null or p_litros <= 0 then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Informe KM, litros e valor.');
  end if;
  if p_posto is null and coalesce(trim(p_posto_informado), '') = '' then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Informe o posto.');
  end if;
  if coalesce(p_foto_path, '') = '' then
    return jsonb_build_object('status', 'erro', 'mensagem', 'A foto da bomba é obrigatória.');
  end if;

  -- registro feito sem sinal e enviado depois: aceita a hora do celular até 72 h atrás
  if p_data_hora is not null then
    if p_data_hora between now() - interval '72 hours' and now() + interval '5 minutes' then
      v_quando := least(p_data_hora, now());
    else
      v_alertas := array_append(v_alertas, 'DATA_HORA_SUSPEITA');
    end if;
  end if;

  select * into v from comb_veiculos where id = p_veiculo for update;

  -- abastecimento anterior do veículo (qualquer status exceto recusado)
  select km, data_hora into v_ant from comb_abastecimentos
   where veiculo_id = p_veiculo and status <> 'recusado' and data_hora < v_quando
   order by data_hora desc limit 1;

  -- posto, distância e preço
  if p_posto is not null then
    select * into p from comb_postos where id = p_posto;
    v_preco := comb_preco_vigente(p_posto, v.combustivel);
    if p_lat is not null and p.lat is not null then
      v_dist := comb_distancia_m(p_lat, p_lng, p.lat, p.lng);
      if v_dist > p.raio_m then v_alertas := array_append(v_alertas, 'GPS_LONGE_POSTO'); end if;
    end if;
    if v_preco is null then v_alertas := array_append(v_alertas, 'POSTO_SEM_PRECO'); end if;
  else
    v_alertas := array_append(v_alertas, 'POSTO_FORA_LISTA');
  end if;
  if p_lat is null then v_alertas := array_append(v_alertas, 'SEM_GPS'); end if;

  -- KM
  if p_km <= greatest(v.km_atual, coalesce(v_ant.km, 0)) then
    v_alertas := array_append(v_alertas, 'KM_MENOR_QUE_ANTERIOR');
  elsif greatest(v.km_atual, coalesce(v_ant.km, 0)) > 0
        and p_km - greatest(v.km_atual, coalesce(v_ant.km, 0)) > cfg.salto_km_alerta then
    v_alertas := array_append(v_alertas, 'KM_SALTO_ALTO');
  end if;

  -- intervalo
  if v_ant.data_hora is not null and v_ant.data_hora > v_quando - make_interval(hours => cfg.intervalo_min_horas) then
    v_alertas := array_append(v_alertas, 'INTERVALO_CURTO');
  end if;

  -- valor acima do que cabe no tanque
  if p_valor > v.tanque_litros * coalesce(v_preco, 8) * (1 + cfg.margem_valor_pct / 100) then
    v_alertas := array_append(v_alertas, 'VALOR_ACIMA_TANQUE');
  end if;

  -- litros digitados acima do tanque
  if p_litros > v.tanque_litros * 1.05 then
    v_alertas := array_append(v_alertas, 'LITROS_ACIMA_TANQUE');
  end if;

  -- preço por litro pelo que o motorista digitou (valor ÷ litros). Os dois são arredondados,
  -- então a tolerância aqui é maior (5%); o conferente confere o exato pela foto.
  if v_preco is not null and (p_valor::numeric / p_litros) > v_preco * 1.05 then
    v_alertas := array_append(v_alertas, 'PRECO_DIGITADO_ACIMA_TABELA');
  end if;

  -- veículo assumido de outro motorista nas últimas 24 h
  select max(h.inicio) into v_troca from comb_vinculos_historico h
   where h.veiculo_id = p_veiculo and h.motorista_id = v_mot and h.fim is null
     and h.inicio > now() - interval '24 hours'
     and exists (select 1 from comb_vinculos_historico h2
                  where h2.veiculo_id = p_veiculo and h2.motorista_id <> v_mot
                    and h2.encerrado_por = 'outro_motorista' and h2.fim = h.inicio);
  if v_troca is not null then v_alertas := array_append(v_alertas, 'VEICULO_TROCADO_HOJE'); end if;

  -- CNH vencida
  if exists (select 1 from comb_motoristas where id = v_mot and cnh_validade < current_date) then
    v_alertas := array_append(v_alertas, 'CNH_VENCIDA');
  end if;

  insert into comb_abastecimentos (data_hora, motorista_id, veiculo_id, km, valor_informado, litros_informado, posto_id, posto_informado,
      posto_sugerido_gps, lat, lng, precisao_m, distancia_posto_m, foto_path, combustivel, preco_tabela,
      litros_estimados, km_anterior, alertas)
  values (v_quando, v_mot, p_veiculo, p_km, p_valor, p_litros, p_posto, nullif(trim(p_posto_informado), ''),
      coalesce(p_posto_sugerido_gps, false), p_lat, p_lng, p_precisao, v_dist, p_foto_path, v.combustivel, v_preco,
      case when v_preco > 0 then round(p_valor / v_preco, 2) end,
      greatest(v.km_atual, coalesce(v_ant.km, 0)), v_alertas)
  returning id into v_id;

  if p_km > v.km_atual then update comb_veiculos set km_atual = p_km where id = p_veiculo; end if;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'alertas', to_jsonb(v_alertas),
    'litros_estimados', case when v_preco > 0 then round(p_valor / v_preco, 2) end);
end $$;

create or replace function comb_corrigir(p_token text, p_id bigint, p_km int, p_valor int, p_litros int, p_foto_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_mot uuid; a comb_abastecimentos;
begin
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;
  select * into a from comb_abastecimentos where id = p_id and motorista_id = v_mot for update;
  if a.id is null or a.status <> 'correcao' then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Registro não está aguardando correção.');
  end if;
  update comb_abastecimentos set
    historico = historico || jsonb_build_object('em', now(), 'acao', 'corrigido_pelo_motorista',
                  'antes', jsonb_build_object('km', a.km, 'valor', a.valor_informado, 'litros', a.litros_informado, 'foto', a.foto_path)),
    km = coalesce(p_km, km), valor_informado = coalesce(p_valor, valor_informado),
    litros_informado = coalesce(p_litros, litros_informado),
    foto_path = coalesce(nullif(p_foto_path, ''), foto_path),
    litros_estimados = case when preco_tabela > 0 then round(coalesce(p_valor, valor_informado) / preco_tabela, 2) end,
    status = 'pendente'
  where id = p_id;
  if p_km is not null then
    update comb_veiculos set km_atual = greatest(km_atual, p_km) where id = a.veiculo_id;
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

create or replace function comb_conferir(p_id bigint, p_acao text, p_litros numeric default null,
                                         p_valor numeric default null, p_obs text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg comb_config; a comb_abastecimentos; v comb_veiculos;
  v_alertas text[]; v_preco_l numeric; v_kml numeric; v_ant_km int;
begin
  if not comb_eh_conferente() then raise exception 'Sem permissão de conferente'; end if;
  if p_acao not in ('aprovado','correcao','recusado') then raise exception 'Ação inválida'; end if;
  if p_acao in ('correcao','recusado') and coalesce(trim(p_obs), '') = '' then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Informe o motivo.');
  end if;

  select * into cfg from comb_config where id = 1;
  select * into a from comb_abastecimentos where id = p_id for update;
  if a.id is null then return jsonb_build_object('status', 'erro', 'mensagem', 'Registro não encontrado.'); end if;
  if a.status <> 'pendente' then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Este registro não está pendente (status: ' || a.status || ').');
  end if;
  if a.motorista_id is not null and exists (
       select 1 from comb_conferentes c join comb_motoristas m on m.id = a.motorista_id
        where c.user_id = auth.uid() and lower(c.nome) = lower(m.nome)) then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Você não pode conferir o próprio abastecimento.');
  end if;
  select * into v from comb_veiculos where id = a.veiculo_id;

  v_alertas := a.alertas;
  if p_acao = 'aprovado' then
    if p_litros is null or p_litros <= 0 or p_valor is null or p_valor <= 0 then
      return jsonb_build_object('status', 'erro', 'mensagem', 'Informe litros e valor lidos na foto.');
    end if;
    v_preco_l := round(p_valor / p_litros, 3);
    if a.preco_tabela is not null and v_preco_l > a.preco_tabela * (1 + cfg.margem_preco_pct / 100) then
      v_alertas := array_append(v_alertas, 'PRECO_ACIMA_TABELA');
    end if;
    if p_litros > v.tanque_litros * 1.05 then v_alertas := array_append(v_alertas, 'LITROS_ACIMA_TANQUE'); end if;
    if abs(p_valor - a.valor_informado) > 1.5 then v_alertas := array_append(v_alertas, 'VALOR_DIFERENTE_DO_DIGITADO'); end if;
    if a.litros_informado is not null and abs(p_litros - a.litros_informado) > 1.5 then
      v_alertas := array_append(v_alertas, 'LITROS_DIFERENTE_DO_DIGITADO');
    end if;
    -- km/l pelo método de reposição: km rodados desde o último ÷ litros repostos agora
    select km into v_ant_km from comb_abastecimentos
     where veiculo_id = a.veiculo_id and status = 'aprovado' and data_hora < a.data_hora
     order by data_hora desc limit 1;
    if v_ant_km is not null and a.km > v_ant_km then
      v_kml := round((a.km - v_ant_km) / p_litros, 2);
      if (v.kml_min is not null and v_kml < v.kml_min) or (v.kml_max is not null and v_kml > v.kml_max) then
        v_alertas := array_append(v_alertas, 'KML_FORA_DA_FAIXA');
      end if;
    end if;
  end if;

  update comb_abastecimentos set
    status = p_acao,
    litros = coalesce(p_litros, litros), valor = coalesce(p_valor, valor),
    preco_litro = coalesce(v_preco_l, preco_litro), kml = coalesce(v_kml, kml),
    alertas = (select coalesce(array_agg(distinct x), '{}') from unnest(v_alertas) x),
    obs_conferente = nullif(trim(p_obs), ''),
    conferido_por = auth.uid(), conferido_em = now(),
    historico = historico || jsonb_build_object('em', now(), 'acao', p_acao, 'por', auth.uid(),
                  'obs', nullif(trim(p_obs), ''), 'litros', p_litros, 'valor', p_valor)
  where id = p_id;

  return jsonb_build_object('status', 'ok', 'preco_litro', v_preco_l, 'kml', v_kml);
end $$;

create or replace function comb_sessao(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mot uuid; r jsonb;
begin
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;

  select jsonb_build_object(
    'status', 'ok',
    'motorista', jsonb_build_object('id', m.id, 'nome', m.nome,
                   'cnh_vencida', m.cnh_validade is not null and m.cnh_validade < current_date),
    'veiculo', (select jsonb_build_object('id', v.id, 'placa', v.placa, 'modelo', v.modelo,
                         'combustivel', v.combustivel, 'km_atual', v.km_atual, 'desde', vi.desde)
                  from comb_vinculos vi join comb_veiculos v on v.id = vi.veiculo_id
                 where vi.motorista_id = m.id),
    'correcoes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'data_hora', a.data_hora,
                         'km', a.km, 'valor', a.valor_informado, 'litros', a.litros_informado, 'obs', a.obs_conferente) order by a.data_hora)
                  from comb_abastecimentos a where a.motorista_id = m.id and a.status = 'correcao'), '[]'),
    'ultimos', coalesce((select jsonb_agg(x order by x->>'data_hora' desc) from (
                  select jsonb_build_object('id', a.id, 'data_hora', a.data_hora, 'placa', v.placa,
                         'km', a.km, 'valor', a.valor_informado, 'litros', a.litros_informado, 'status', a.status,
                         'posto', coalesce(p.nome, a.posto_informado)) x
                    from comb_abastecimentos a join comb_veiculos v on v.id = a.veiculo_id
                    left join comb_postos p on p.id = a.posto_id
                   where a.motorista_id = m.id order by a.data_hora desc limit 5) s), '[]')
  ) into r
  from comb_motoristas m where m.id = v_mot;
  return r;
end $$;

-- a visão precisa ser recriada para incluir a coluna nova
drop view if exists comb_v_abastecimentos;
create or replace view comb_v_abastecimentos with (security_invoker = true) as
select a.*, m.nome as motorista_nome, v.placa, v.modelo, v.tanque_litros, v.kml_min, v.kml_max,
       coalesce(p.nome, a.posto_informado) as posto_nome, p.cidade as posto_cidade,
       cardinality(a.alertas) as qtd_alertas
  from comb_abastecimentos a
  join comb_motoristas m on m.id = a.motorista_id
  join comb_veiculos v on v.id = a.veiculo_id
  left join comb_postos p on p.id = a.posto_id;

-- permissões: funções do motorista só pela service_role
revoke all on function comb_registrar(text,uuid,integer,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz) from public, anon, authenticated;
grant execute on function comb_registrar(text,uuid,integer,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz) to service_role;
revoke all on function comb_corrigir(text,bigint,integer,integer,integer,text) from public, anon, authenticated;
grant execute on function comb_corrigir(text,bigint,integer,integer,integer,text) to service_role;
revoke all on function comb_sessao(text) from public, anon, authenticated;
grant execute on function comb_sessao(text) to service_role;
revoke all on function comb_conferir(bigint,text,numeric,numeric,text) from public, anon;
grant execute on function comb_conferir(bigint,text,numeric,numeric,text) to authenticated, service_role;
