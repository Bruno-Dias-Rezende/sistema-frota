-- =====================================================================
-- Grupo Arizona — Controle de Combustível (protótipo v1)
-- Data: 19/12/2026
--
-- O que este script cria:
--   * Cadastros: motoristas, veículos, postos e preços por combustível
--   * Vínculo motorista x veículo (atual) + histórico completo (multas)
--   * Dispositivos (celular salvo) com token, 1 celular ativo por motorista
--   * Abastecimentos com foto, GPS, alertas automáticos e conferência
--   * Funções (RPC) usadas pelo app do motorista e pelo conferente
--   * Bucket privado de fotos no Storage
--
-- Segurança:
--   * O motorista NÃO tem usuário no Supabase Auth. Tudo que ele faz passa
--     pelas rotas /api/combustivel/* do Next.js, que usam a chave service_role
--     e validam o token do celular. As funções do motorista só podem ser
--     executadas pela service_role.
--   * O conferente é um usuário do portal (Supabase Auth) cadastrado em
--     comb_conferentes. Quando houver um controle geral de permissões,
--     basta trocar o corpo de comb_eh_conferente().
--
-- Regras definidas em 19/12/2026:
--   * KM e valor digitados pelo motorista são inteiros (sem casas decimais).
--   * Login: 4 primeiros dígitos do CPF; se houver empate, pede +2 dígitos.
--   * Ao assumir um veículo, o vínculo anterior é encerrado (o motorista
--     anterior terá que escolher outro veículo). O histórico é mantido.
--   * Uma foto da bomba (litros e valor). O conferente lê a foto, confirma
--     litros e valor exatos e dá o OK.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configuração (linha única)
-- ---------------------------------------------------------------------
create table if not exists comb_config (
  id                  int primary key default 1 check (id = 1),
  salto_km_alerta     int     not null default 1500,  -- KM acima disso desde o último = alerta
  intervalo_min_horas int     not null default 3,     -- abastecer de novo antes disso = alerta
  margem_preco_pct    numeric not null default 2,     -- preço/litro acima da tabela + X% = alerta
  margem_valor_pct    numeric not null default 15,    -- valor acima de tanque x preço + X% = alerta
  raio_padrao_m       int     not null default 300,
  tentativas_max      int     not null default 8,     -- tentativas de login erradas por IP
  tentativas_janela_min int   not null default 15,
  dias_sessao         int     not null default 180    -- celular fica logado por até X dias sem uso
);
insert into comb_config (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------------
create table if not exists comb_motoristas (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  cpf           char(11) not null unique check (cpf ~ '^[0-9]{11}$'),
  telefone      text,
  cnh_validade  date,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);
create index if not exists comb_motoristas_cpf4 on comb_motoristas (left(cpf, 4));

create table if not exists comb_veiculos (
  id            uuid primary key default gen_random_uuid(),
  placa         text not null unique check (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  modelo        text not null,
  combustivel   text not null check (combustivel in ('diesel_s10','diesel_s500','gasolina','etanol')),
  tanque_litros int  not null check (tanque_litros > 0),
  kml_min       numeric(5,2),
  kml_max       numeric(5,2),
  km_atual      int  not null default 0,
  centro_custo  text,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);

create table if not exists comb_postos (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null,
  cnpj      text,
  cidade    text,
  lat       double precision,
  lng       double precision,
  raio_m    int not null default 300,
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Preço negociado/praticado por posto e combustível, com vigência
create table if not exists comb_precos (
  id            uuid primary key default gen_random_uuid(),
  posto_id      uuid not null references comb_postos(id) on delete cascade,
  combustivel   text not null check (combustivel in ('diesel_s10','diesel_s500','gasolina','etanol')),
  preco         numeric(6,3) not null check (preco > 0),
  vigente_desde date not null default current_date,
  criado_em     timestamptz not null default now(),
  unique (posto_id, combustivel, vigente_desde)
);

-- Conferentes (usuários do portal)
create table if not exists comb_conferentes (
  user_id   uuid primary key,
  nome      text not null,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Vínculo atual motorista x veículo (1 para 1) + histórico
-- ---------------------------------------------------------------------
create table if not exists comb_vinculos (
  veiculo_id   uuid primary key references comb_veiculos(id),
  motorista_id uuid not null unique references comb_motoristas(id),
  desde        timestamptz not null default now()
);

create table if not exists comb_vinculos_historico (
  id           bigint generated always as identity primary key,
  veiculo_id   uuid not null references comb_veiculos(id),
  motorista_id uuid not null references comb_motoristas(id),
  inicio       timestamptz not null default now(),
  fim          timestamptz,
  origem       text not null default 'app',      -- app | admin
  encerrado_por text                              -- 'outro_motorista' | 'troca_propria' | 'admin'
);
create index if not exists comb_vh_veiculo on comb_vinculos_historico (veiculo_id, inicio desc);

-- ---------------------------------------------------------------------
-- Celulares salvos
-- ---------------------------------------------------------------------
create table if not exists comb_dispositivos (
  id           uuid primary key default gen_random_uuid(),
  motorista_id uuid not null references comb_motoristas(id),
  token_hash   text not null unique,
  user_agent   text,
  ip           text,
  ativo        boolean not null default true,
  criado_em    timestamptz not null default now(),
  ultimo_uso   timestamptz not null default now()
);

create table if not exists comb_tentativas (
  id        bigint generated always as identity primary key,
  ip        text,
  sucesso   boolean not null,
  criado_em timestamptz not null default now()
);
create index if not exists comb_tentativas_ip on comb_tentativas (ip, criado_em desc);

-- Eventos para o admin acompanhar (ativação de celular, troca de veículo...)
create table if not exists comb_eventos (
  id           bigint generated always as identity primary key,
  tipo         text not null,
  motorista_id uuid references comb_motoristas(id),
  veiculo_id   uuid references comb_veiculos(id),
  detalhe      jsonb not null default '{}',
  lido         boolean not null default false,
  criado_em    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Abastecimentos
-- ---------------------------------------------------------------------
create table if not exists comb_abastecimentos (
  id                bigint generated always as identity primary key,
  motorista_id      uuid not null references comb_motoristas(id),
  veiculo_id        uuid not null references comb_veiculos(id),
  data_hora         timestamptz not null default now(),   -- gravado pelo servidor
  -- digitado pelo motorista (inteiros)
  km                int not null check (km > 0),
  valor_informado   int not null check (valor_informado > 0),
  -- posto
  posto_id          uuid references comb_postos(id),
  posto_informado   text,                                 -- quando "não está na lista"
  posto_sugerido_gps boolean not null default false,      -- motorista aceitou a sugestão do GPS
  lat               double precision,
  lng               double precision,
  precisao_m        int,
  distancia_posto_m int,
  -- foto
  foto_path         text not null,
  -- calculado na hora
  combustivel       text not null,
  preco_tabela      numeric(6,3),
  litros_estimados  numeric(8,2),
  km_anterior       int,
  -- conferência
  status            text not null default 'pendente'
                    check (status in ('pendente','aprovado','correcao','recusado')),
  litros            numeric(8,2),      -- lido da foto pelo conferente
  valor             numeric(10,2),     -- lido da foto pelo conferente (com centavos)
  preco_litro       numeric(6,3),
  kml               numeric(6,2),
  alertas           text[] not null default '{}',
  obs_conferente    text,
  conferido_por     uuid,
  conferido_em      timestamptz,
  historico         jsonb not null default '[]',   -- correções e ações
  criado_em         timestamptz not null default now()
);
create index if not exists comb_ab_veiculo on comb_abastecimentos (veiculo_id, data_hora desc);
create index if not exists comb_ab_status  on comb_abastecimentos (status, data_hora);
create index if not exists comb_ab_motorista on comb_abastecimentos (motorista_id, data_hora desc);

-- ---------------------------------------------------------------------
-- Funções auxiliares
-- ---------------------------------------------------------------------
create or replace function comb_hash(p text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;

-- Distância em metros (haversine)
create or replace function comb_distancia_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns int language sql immutable as $$
  select round(2 * 6371000 * asin(sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))::int
$$;

create or replace function comb_preco_vigente(p_posto uuid, p_comb text, p_quando timestamptz default now())
returns numeric language sql stable as $$
  select preco from comb_precos
   where posto_id = p_posto and combustivel = p_comb
     and vigente_desde <= (p_quando at time zone 'America/Belem')::date
   order by vigente_desde desc limit 1
$$;

create or replace function comb_eh_conferente() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from comb_conferentes where user_id = auth.uid())
$$;

-- Motorista dono do token (ou null)
create or replace function comb_motorista_do_token(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_disp uuid; v_dias int;
begin
  select dias_sessao into v_dias from comb_config where id = 1;
  select d.motorista_id, d.id into v_id, v_disp
    from comb_dispositivos d join comb_motoristas m on m.id = d.motorista_id
   where d.token_hash = comb_hash(p_token) and d.ativo and m.ativo
     and d.ultimo_uso > now() - make_interval(days => v_dias);
  if v_disp is not null then
    update comb_dispositivos set ultimo_uso = now() where id = v_disp;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 1. Login do motorista (4 dígitos; se empatar, +2 dígitos)
-- ---------------------------------------------------------------------
create or replace function comb_login(p_cpf4 text, p_cpf6 text default null,
                                      p_ip text default null, p_ua text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg comb_config; v_falhas int; v_qtd int; v_mot comb_motoristas;
  v_token text; v_tinha_outro boolean;
begin
  select * into cfg from comb_config where id = 1;

  select count(*) into v_falhas from comb_tentativas
   where ip is not distinct from p_ip and not sucesso
     and criado_em > now() - make_interval(mins => cfg.tentativas_janela_min);
  if v_falhas >= cfg.tentativas_max then
    return jsonb_build_object('status', 'bloqueado',
      'mensagem', 'Muitas tentativas. Aguarde ' || cfg.tentativas_janela_min || ' minutos ou fale com o administrativo.');
  end if;

  if p_cpf4 !~ '^[0-9]{4}$' or (p_cpf6 is not null and p_cpf6 !~ '^[0-9]{2}$') then
    return jsonb_build_object('status', 'invalido', 'mensagem', 'Digite somente números.');
  end if;

  select count(*) into v_qtd from comb_motoristas
   where ativo and left(cpf, 4) = p_cpf4
     and (p_cpf6 is null or substr(cpf, 5, 2) = p_cpf6);

  if v_qtd = 0 then
    insert into comb_tentativas (ip, sucesso) values (p_ip, false);
    return jsonb_build_object('status', 'nao_encontrado',
      'mensagem', 'CPF não encontrado. Confira os números ou fale com o administrativo.');
  elsif v_qtd > 1 then
    if p_cpf6 is null then
      return jsonb_build_object('status', 'mais_digitos',
        'mensagem', 'Mais de um motorista com esses números. Digite o 5º e o 6º dígitos do CPF.');
    end if;
    -- 6 dígitos ainda empatados: caso raríssimo, resolver no cadastro
    insert into comb_tentativas (ip, sucesso) values (p_ip, false);
    return jsonb_build_object('status', 'nao_encontrado',
      'mensagem', 'Não foi possível identificar. Fale com o administrativo.');
  end if;

  select * into v_mot from comb_motoristas
   where ativo and left(cpf, 4) = p_cpf4 and (p_cpf6 is null or substr(cpf, 5, 2) = p_cpf6);

  -- um celular ativo por motorista: ativar num novo desliga o anterior
  select exists(select 1 from comb_dispositivos where motorista_id = v_mot.id and ativo) into v_tinha_outro;
  update comb_dispositivos set ativo = false where motorista_id = v_mot.id and ativo;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into comb_dispositivos (motorista_id, token_hash, user_agent, ip)
  values (v_mot.id, comb_hash(v_token), left(p_ua, 300), p_ip);

  insert into comb_tentativas (ip, sucesso) values (p_ip, true);
  insert into comb_eventos (tipo, motorista_id, detalhe)
  values ('celular_ativado', v_mot.id,
          jsonb_build_object('ip', p_ip, 'user_agent', left(p_ua, 300), 'desligou_anterior', v_tinha_outro));

  return jsonb_build_object('status', 'ok', 'token', v_token,
    'motorista', jsonb_build_object('id', v_mot.id, 'nome', v_mot.nome));
end $$;

-- Sair / "não sou eu"
create or replace function comb_logout(p_token text) returns void
language sql security definer set search_path = public as $$
  update comb_dispositivos set ativo = false where token_hash = comb_hash(p_token)
$$;

-- ---------------------------------------------------------------------
-- 2. Sessão: quem é, qual veículo está vinculado, pendências
-- ---------------------------------------------------------------------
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
                         'km', a.km, 'valor', a.valor_informado, 'obs', a.obs_conferente) order by a.data_hora)
                  from comb_abastecimentos a where a.motorista_id = m.id and a.status = 'correcao'), '[]'),
    'ultimos', coalesce((select jsonb_agg(x order by x->>'data_hora' desc) from (
                  select jsonb_build_object('id', a.id, 'data_hora', a.data_hora, 'placa', v.placa,
                         'km', a.km, 'valor', a.valor_informado, 'status', a.status,
                         'posto', coalesce(p.nome, a.posto_informado)) x
                    from comb_abastecimentos a join comb_veiculos v on v.id = a.veiculo_id
                    left join comb_postos p on p.id = a.posto_id
                   where a.motorista_id = m.id order by a.data_hora desc limit 5) s), '[]')
  ) into r
  from comb_motoristas m where m.id = v_mot;
  return r;
end $$;

-- Lista de veículos para troca manual (com quem está cada um)
create or replace function comb_veiculos_lista(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mot uuid;
begin
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;
  return jsonb_build_object('status', 'ok', 'veiculos', coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'placa', v.placa, 'modelo', v.modelo,
             'motorista_atual', split_part(m.nome, ' ', 1),
             'meu', vi.motorista_id = v_mot) order by v.placa)
      from comb_veiculos v
      left join comb_vinculos vi on vi.veiculo_id = v.id
      left join comb_motoristas m on m.id = vi.motorista_id
     where v.ativo), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- 3. Assumir veículo (encerra vínculos anteriores, guarda histórico)
-- ---------------------------------------------------------------------
create or replace function comb_assumir_veiculo(p_token text, p_veiculo uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mot uuid; v_outro uuid; v_meu_antigo uuid;
begin
  v_mot := comb_motorista_do_token(p_token);
  if v_mot is null then return jsonb_build_object('status', 'sem_sessao'); end if;
  if not exists (select 1 from comb_veiculos where id = p_veiculo and ativo) then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Veículo não encontrado.');
  end if;

  -- trava as linhas para evitar dois motoristas assumindo ao mesmo tempo
  perform 1 from comb_vinculos where veiculo_id = p_veiculo or motorista_id = v_mot for update;

  select motorista_id into v_outro from comb_vinculos where veiculo_id = p_veiculo;
  if v_outro = v_mot then
    return jsonb_build_object('status', 'ok', 'mudou', false);
  end if;
  select veiculo_id into v_meu_antigo from comb_vinculos where motorista_id = v_mot;

  -- encerra o vínculo de quem estava no veículo
  if v_outro is not null then
    update comb_vinculos_historico set fim = now(), encerrado_por = 'outro_motorista'
     where veiculo_id = p_veiculo and motorista_id = v_outro and fim is null;
    delete from comb_vinculos where veiculo_id = p_veiculo;
  end if;
  -- encerra o vínculo antigo deste motorista (ele só fica com um veículo)
  if v_meu_antigo is not null then
    update comb_vinculos_historico set fim = now(), encerrado_por = 'troca_propria'
     where veiculo_id = v_meu_antigo and motorista_id = v_mot and fim is null;
    delete from comb_vinculos where motorista_id = v_mot;
  end if;

  insert into comb_vinculos (veiculo_id, motorista_id) values (p_veiculo, v_mot);
  insert into comb_vinculos_historico (veiculo_id, motorista_id) values (p_veiculo, v_mot);
  insert into comb_eventos (tipo, motorista_id, veiculo_id, detalhe)
  values ('troca_veiculo', v_mot, p_veiculo,
          jsonb_build_object('motorista_anterior', v_outro, 'veiculo_anterior', v_meu_antigo));

  return jsonb_build_object('status', 'ok', 'mudou', true, 'tirou_de', v_outro is not null);
end $$;

-- ---------------------------------------------------------------------
-- 4. Postos próximos (GPS) com preço do combustível do veículo
-- ---------------------------------------------------------------------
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
               'distancia_m', d.dist,
               'dentro_raio', d.dist is not null and d.dist <= p.raio_m,
               'preco', comb_preco_vigente(p.id, v_comb),
               'ordem', coalesce(d.dist, 99999999)) x
        from comb_postos p
        cross join lateral (select case when p_lat is null or p.lat is null then null
                                        else comb_distancia_m(p_lat, p_lng, p.lat, p.lng) end as dist) d
       where p.ativo) s), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- 5. Registrar abastecimento (calcula alertas)
-- ---------------------------------------------------------------------
create or replace function comb_registrar(
  p_token text, p_veiculo uuid, p_km int, p_valor int,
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
  if p_km is null or p_km <= 0 or p_valor is null or p_valor <= 0 then
    return jsonb_build_object('status', 'erro', 'mensagem', 'Informe KM e valor.');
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

  insert into comb_abastecimentos (data_hora, motorista_id, veiculo_id, km, valor_informado, posto_id, posto_informado,
      posto_sugerido_gps, lat, lng, precisao_m, distancia_posto_m, foto_path, combustivel, preco_tabela,
      litros_estimados, km_anterior, alertas)
  values (v_quando, v_mot, p_veiculo, p_km, p_valor, p_posto, nullif(trim(p_posto_informado), ''),
      coalesce(p_posto_sugerido_gps, false), p_lat, p_lng, p_precisao, v_dist, p_foto_path, v.combustivel, v_preco,
      case when v_preco > 0 then round(p_valor / v_preco, 2) end,
      greatest(v.km_atual, coalesce(v_ant.km, 0)), v_alertas)
  returning id into v_id;

  if p_km > v.km_atual then update comb_veiculos set km_atual = p_km where id = p_veiculo; end if;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'alertas', to_jsonb(v_alertas),
    'litros_estimados', case when v_preco > 0 then round(p_valor / v_preco, 2) end);
end $$;

-- Motorista corrige um registro devolvido pelo conferente
create or replace function comb_corrigir(p_token text, p_id bigint, p_km int, p_valor int, p_foto_path text)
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
                  'antes', jsonb_build_object('km', a.km, 'valor', a.valor_informado, 'foto', a.foto_path)),
    km = coalesce(p_km, km), valor_informado = coalesce(p_valor, valor_informado),
    foto_path = coalesce(nullif(p_foto_path, ''), foto_path),
    litros_estimados = case when preco_tabela > 0 then round(coalesce(p_valor, valor_informado) / preco_tabela, 2) end,
    status = 'pendente'
  where id = p_id;
  if p_km is not null then
    update comb_veiculos set km_atual = greatest(km_atual, p_km) where id = a.veiculo_id;
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

-- ---------------------------------------------------------------------
-- 6. Conferência (usuário do portal)
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 7. Multas: quem dirigia a placa no dia/hora
-- ---------------------------------------------------------------------
create or replace function comb_quem_dirigia(p_placa text, p_quando timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_vei uuid;
begin
  if not comb_eh_conferente() and auth.role() <> 'service_role' then raise exception 'Sem permissão'; end if;
  select id into v_vei from comb_veiculos where placa = upper(replace(replace(p_placa, '-', ''), ' ', ''));
  if v_vei is null then return jsonb_build_object('status', 'erro', 'mensagem', 'Placa não cadastrada.'); end if;
  return jsonb_build_object('status', 'ok',
    'vinculo', (select jsonb_build_object('motorista', m.nome, 'cpf', m.cpf, 'telefone', m.telefone,
                         'inicio', h.inicio, 'fim', h.fim)
                  from comb_vinculos_historico h join comb_motoristas m on m.id = h.motorista_id
                 where h.veiculo_id = v_vei and h.inicio <= p_quando and (h.fim is null or h.fim > p_quando)
                 order by h.inicio desc limit 1),
    -- reforço: abastecimentos do veículo 48 h antes e depois
    'abastecimentos_proximos', coalesce((select jsonb_agg(jsonb_build_object('data_hora', a.data_hora,
                         'motorista', m.nome, 'km', a.km) order by a.data_hora)
                  from comb_abastecimentos a join comb_motoristas m on m.id = a.motorista_id
                 where a.veiculo_id = v_vei and a.data_hora between p_quando - interval '48 hours'
                                                                and p_quando + interval '48 hours'), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- Views para o conferente / painel
-- ---------------------------------------------------------------------
create or replace view comb_v_abastecimentos with (security_invoker = true) as
select a.*, m.nome as motorista_nome, v.placa, v.modelo, v.tanque_litros, v.kml_min, v.kml_max,
       coalesce(p.nome, a.posto_informado) as posto_nome, p.cidade as posto_cidade,
       cardinality(a.alertas) as qtd_alertas
  from comb_abastecimentos a
  join comb_motoristas m on m.id = a.motorista_id
  join comb_veiculos v on v.id = a.veiculo_id
  left join comb_postos p on p.id = a.posto_id;

-- ---------------------------------------------------------------------
-- RLS: tudo fechado; conferente lê e cadastra; motorista só via service_role
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['comb_config','comb_motoristas','comb_veiculos','comb_postos','comb_precos',
                           'comb_conferentes','comb_vinculos','comb_vinculos_historico','comb_dispositivos',
                           'comb_tentativas','comb_eventos','comb_abastecimentos']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;

  foreach t in array array['comb_config','comb_motoristas','comb_veiculos','comb_postos','comb_precos',
                           'comb_conferentes','comb_vinculos','comb_vinculos_historico','comb_eventos',
                           'comb_abastecimentos']
  loop
    execute format('drop policy if exists %I on %I', t || '_conf_select', t);
    execute format('create policy %I on %I for select to authenticated using (comb_eh_conferente())',
                   t || '_conf_select', t);
  end loop;

  -- cadastros editáveis pelo conferente
  foreach t in array array['comb_motoristas','comb_veiculos','comb_postos','comb_precos','comb_config']
  loop
    execute format('drop policy if exists %I on %I', t || '_conf_write', t);
    execute format('create policy %I on %I for all to authenticated using (comb_eh_conferente()) with check (comb_eh_conferente())',
                   t || '_conf_write', t);
  end loop;
  execute 'drop policy if exists comb_eventos_conf_update on comb_eventos';
  execute 'create policy comb_eventos_conf_update on comb_eventos for update to authenticated using (comb_eh_conferente())';
end $$;

-- Funções do motorista: somente service_role (rotas do Next.js)
do $$
declare f text;
begin
  foreach f in array array[
    'comb_login(text,text,text,text)', 'comb_logout(text)', 'comb_sessao(text)',
    'comb_veiculos_lista(text)', 'comb_assumir_veiculo(text,uuid)',
    'comb_postos_proximos(text,double precision,double precision)',
    'comb_registrar(text,uuid,integer,integer,uuid,text,boolean,double precision,double precision,integer,text,timestamptz)',
    'comb_corrigir(text,bigint,integer,integer,text)', 'comb_motorista_do_token(text)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  execute 'revoke all on function comb_conferir(bigint,text,numeric,numeric,text) from public, anon';
  execute 'grant execute on function comb_conferir(bigint,text,numeric,numeric,text) to authenticated, service_role';
  execute 'revoke all on function comb_quem_dirigia(text,timestamptz) from public, anon';
  execute 'grant execute on function comb_quem_dirigia(text,timestamptz) to authenticated, service_role';
end $$;

-- ---------------------------------------------------------------------
-- Storage: bucket privado das fotos (máx. 3 MB por foto, só imagem)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('combustivel-fotos', 'combustivel-fotos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

-- Conferente pode abrir as fotos (link temporário gerado no navegador)
drop policy if exists comb_fotos_conferente on storage.objects;
create policy comb_fotos_conferente on storage.objects for select to authenticated
  using (bucket_id = 'combustivel-fotos' and public.comb_eh_conferente());
