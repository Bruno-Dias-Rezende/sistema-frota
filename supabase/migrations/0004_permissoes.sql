-- =====================================================================
-- Grupo Arizona — Controle de Combustível
-- 0004 (19/12/2026): permissões explícitas das tabelas.
-- Projetos novos do Supabase não liberam automaticamente as tabelas novas
-- para a API. Sem isso, a tela de conferência mostra "Erro ao carregar".
-- Quem vê o quê continua sendo decidido pelo RLS (só quem está em
-- comb_conferentes). Seguro rodar mais de uma vez; não muda dados.
-- =====================================================================

-- servidor (rotas do motorista): acesso total, como o Supabase faz por padrão
grant usage on schema public to service_role, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- usuários logados (conferente): leitura; o RLS filtra
grant select on
  comb_config, comb_motoristas, comb_veiculos, comb_postos, comb_precos, comb_conferentes,
  comb_vinculos, comb_vinculos_historico, comb_eventos, comb_abastecimentos, comb_v_abastecimentos
to authenticated;

-- cadastros editáveis pelo conferente (o RLS confere se é conferente)
grant insert, update on comb_motoristas, comb_veiculos, comb_postos, comb_precos, comb_config to authenticated;
grant update on comb_eventos to authenticated;

-- visitantes sem login: nada
revoke all on all tables in schema public from anon;

-- funções usadas pela tela de conferência
grant execute on function comb_eh_conferente() to authenticated;
grant execute on function comb_conferir(bigint,text,numeric,numeric,text) to authenticated;
grant execute on function comb_quem_dirigia(text,timestamptz) to authenticated;

-- tabelas criadas no futuro já nascem liberadas para o servidor
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
