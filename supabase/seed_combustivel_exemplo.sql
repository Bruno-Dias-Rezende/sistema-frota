-- Dados de EXEMPLO para testar o módulo Combustível (rodar só no banco de teste).
-- Postos e pessoas fictícios; coordenadas aproximadas de Macapá, Ferreira Gomes e Tartarugalzinho (AP).

insert into comb_motoristas (nome, cpf, telefone, cnh_validade) values
  ('João Batista Silva',   '12345678901', '96991110001', '2028-05-10'),
  ('Pedro Henrique Costa', '98765432100', '96991110002', '2027-11-30'),
  ('Carlos Souza Lima',    '12349988776', '96991110003', '2026-01-15'),  -- mesmo início 1234: pede +2 dígitos
  ('Marcos Antônio Reis',  '45678912300', '96991110004', '2029-02-01')
on conflict (cpf) do nothing;

insert into comb_veiculos (placa, modelo, combustivel, tanque_litros, kml_min, kml_max, km_atual, centro_custo) values
  ('QLA1A23', 'Toyota Hilux 2.8',      'diesel_s10', 80,  8,  11, 85230, 'Operação'),
  ('QLB2B34', 'Mitsubishi L200 Triton','diesel_s10', 75,  8,  11, 64110, 'Operação'),
  ('QLC3C45', 'VW Constellation 24.280','diesel_s10', 275, 2.2, 3.2, 210400, 'Transporte'),
  ('QLD4D56', 'Fiat Strada 1.3',       'gasolina',   55,  10, 13, 31200, 'Administrativo')
on conflict (placa) do nothing;

insert into comb_postos (nome, cnpj, cidade, lat, lng, raio_m) values
  ('Posto Exemplo Centro',          '00.000.000/0001-01', 'Macapá',          0.0355, -51.0705, 300),
  ('Posto Exemplo BR-156 Km 12',    '00.000.000/0001-02', 'Macapá',          0.1180, -51.1050, 300),
  ('Posto Exemplo Ferreira Gomes',  '00.000.000/0001-03', 'Ferreira Gomes',  0.8569, -51.1795, 400),
  ('Posto Exemplo Tartarugalzinho', '00.000.000/0001-04', 'Tartarugalzinho', 1.5064, -50.9119, 400);

insert into comb_precos (posto_id, combustivel, preco, vigente_desde)
select p.id, c.comb, c.preco + (row_number() over () % 3) * 0.05, current_date - 30
  from comb_postos p
 cross join (values ('diesel_s10', 6.59), ('diesel_s500', 6.39), ('gasolina', 6.89), ('etanol', 5.49)) c(comb, preco)
on conflict do nothing;

-- vínculos iniciais
insert into comb_vinculos (veiculo_id, motorista_id)
select v.id, m.id from comb_veiculos v join comb_motoristas m
    on (v.placa, m.cpf) in (('QLA1A23','12345678901'), ('QLB2B34','98765432100'), ('QLC3C45','45678912300'))
on conflict do nothing;
insert into comb_vinculos_historico (veiculo_id, motorista_id, inicio, origem)
select veiculo_id, motorista_id, desde, 'admin' from comb_vinculos;
