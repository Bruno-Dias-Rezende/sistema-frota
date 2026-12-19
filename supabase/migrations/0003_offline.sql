-- =====================================================================
-- Grupo Arizona — Controle de Combustível
-- 0003 (19/12/2026): funcionamento sem internet no app do motorista.
--   * comb_abastecimentos.id_cliente: código gerado no celular; se o mesmo registro
--     for reenviado (sinal caiu no meio), não duplica
--   * comb_postos_proximos devolve lat/lng/raio, para o celular guardar a lista e
--     sugerir o posto pelo GPS mesmo sem sinal
-- Rodar UMA vez no SQL Editor, depois do 0002.
-- =====================================================================

alter table comb_abastecimentos add column if not exists id_cliente uuid unique;

drop function if exists comb_registrar(text,uuid,integer,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz);

create or replace function comb_registrar(
  p_token text, p_veiculo uuid, p_km int, p_valor int, p_litros int,
  p_posto uuid, p_posto_informado text, p_posto_sugerido_gps boolean,
  p_lat float8, p_lng float8, p_precisao int, p_foto_path text,
  p_data_hora timestamptz default null,   -- hora em que o motorista registrou (envio offline)
  p_id_cliente uuid default null)         -- código gerado no celular: evita registro duplicado no reenvio
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg comb_config; v_mot uuid; v comb_veiculos; p comb_postos;
  v_preco numeric; v_dist int; v_ant record; v_alertas text[] := '{}';
  v_id bigint; v_troca timestamptz; v_quando timestamptz := now();
begin
  select * into cfg from comb_config where id = 1;
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;

  -- reenvio do mesmo abastecimento (sinal caiu depois de chegar ao servidor): devolve o que já existe
  if p_id_cliente is not null then
    select id into v_id from comb_abastecimentos where id_cliente = p_id_cliente;
    if v_id is not null then
      return jsonb_build_object('status', 'ok', 'id', v_id, 'duplicado', true, 'alertas', '[]'::jsonb);
    end if;
  end if;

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

  insert into comb_abastecimentos (id_cliente, data_hora, motorista_id, veiculo_id, km, valor_informado, litros_informado, posto_id, posto_informado,
      posto_sugerido_gps, lat, lng, precisao_m, distancia_posto_m, foto_path, combustivel, preco_tabela,
      litros_estimados, km_anterior, alertas)
  values (p_id_cliente, v_quando, v_mot, p_veiculo, p_km, p_valor, p_litros, p_posto, nullif(trim(p_posto_informado), ''),
      coalesce(p_posto_sugerido_gps, false), p_lat, p_lng, p_precisao, v_dist, p_foto_path, v.combustivel, v_preco,
      case when v_preco > 0 then round(p_valor / v_preco, 2) end,
      greatest(v.km_atual, coalesce(v_ant.km, 0)), v_alertas)
  returning id into v_id;

  if p_km > v.km_atual then update comb_veiculos set km_atual = p_km where id = p_veiculo; end if;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'alertas', to_jsonb(v_alertas),
    'litros_estimados', case when v_preco > 0 then round(p_valor / v_preco, 2) end);
end $$;

create or replace function comb_postos_proximos(p_token text, p_lat float8, p_lng float8) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mot uuid; v_comb text;
begin
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;
  select v.combustivel into v_comb from comb_vinculos vi join comb_veiculos v on v.id = vi.veiculo_id
   where vi.motorista_id = v_mot;

  return jsonb_build_object('status', 'ok', 'postos', coalesce((
    select jsonb_agg(x order by (x->>'ordem')::int, x->>'nome') from (
      select jsonb_build_object('id', p.id, 'nome', p.nome, 'cidade', p.cidade,
               'distancia_m', d.dist, 'lat', p.lat, 'lng', p.lng, 'raio_m', p.raio_m,
               'dentro_raio', d.dist is not null and d.dist <= p.raio_m,
               'preco', comb_preco_vigente(p.id, v_comb),
               'ordem', coalesce(d.dist, 99999999)) x
        from comb_postos p
        cross join lateral (select case when p_lat is null or p.lat is null then null
                                        else comb_distancia_m(p_lat, p_lng, p.lat, p.lng) end as dist) d
       where p.ativo) s), '[]'));
end $$;

-- a visão inclui a coluna nova
drop view if exists comb_v_abastecimentos;
create or replace view comb_v_abastecimentos with (security_invoker = true) as
select a.*, m.nome as motorista_nome, v.placa, v.modelo, v.tanque_litros, v.kml_min, v.kml_max,
       coalesce(p.nome, a.posto_informado) as posto_nome, p.cidade as posto_cidade,
       cardinality(a.alertas) as qtd_alertas
  from comb_abastecimentos a
  join comb_motoristas m on m.id = a.motorista_id
  join comb_veiculos v on v.id = a.veiculo_id
  left join comb_postos p on p.id = a.posto_id;

revoke all on function comb_registrar(text,uuid,integer,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz,uuid) from public, anon, authenticated;
grant execute on function comb_registrar(text,uuid,integer,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz,uuid) to service_role;
revoke all on function comb_postos_proximos(text,double precision,double precision) from public, anon, authenticated;
grant execute on function comb_postos_proximos(text,double precision,double precision) to service_role;
