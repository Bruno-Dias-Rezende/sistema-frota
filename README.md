# Grupo Arizona — Controle de Combustível

App web para celular (motorista) e tela de conferência (escritório). Next.js no Vercel + Supabase.

| Endereço | Quem usa | O que faz |
|---|---|---|
| `/m/combustivel` | Motorista (celular) | 4 primeiros dígitos do CPF no 1º acesso, confirma o veículo, KM, litros, valor, posto pelo GPS e foto da bomba |
| `/conferencia` | Conferente | Fila com foto + alertas, leitura de litros/valor da foto e OK; multas; celulares e trocas; cadastros |
| `/` | Todos | Tela inicial com os dois acessos |

## Regras principais
- KM, litros e valor digitados pelo motorista são **inteiros** (123 km, 52 L, R$ 349). O conferente digita litros e valor exatos lidos na foto.
- Login: 4 primeiros dígitos do CPF. Se dois motoristas tiverem os mesmos 4, o sistema pede o 5º e o 6º só para eles. O celular fica salvo (cookie seguro, 1 ano). **Um celular ativo por motorista**; cada ativação aparece em "Celulares e trocas". 8 tentativas erradas por IP bloqueiam por 15 min.
- Vínculo motorista × veículo: o app sempre pergunta "Você está no veículo X?". Se o motorista escolher outro veículo, o vínculo do anterior é encerrado e ele terá que escolher no próximo acesso. **Toda troca fica no histórico com início e fim**, e a aba Multas responde "quem dirigia a placa X no dia/hora Y".
- Data/hora gravadas pelo sistema; GPS sugere o posto (raio configurável por posto); uma foto da bomba, tirada na hora, reduzida no celular (~300 KB) e com carimbo de data/hora.
- **Sem internet:** depois do primeiro acesso com sinal, o app abre mesmo offline (service worker), usa a cópia da sessão e da lista de postos (posto sugerido pelo GPS, que funciona sem sinal) e guarda o abastecimento com a foto no celular. Envia sozinho quando o sinal volta (no Android, até com o app fechado), sem duplicar (código único por registro). O conferente vê "Registrado sem internet · chegou às hh:mm". Trocar de veículo exige sinal.
- Alertas automáticos: KM menor/salto alto, abasteceu de novo em < 3 h, valor maior que o tanque, posto fora da lista, GPS longe do posto, sem GPS, posto sem preço, veículo assumido de outro motorista nas últimas 24 h, CNH vencida. Litros acima do tanque e valor ÷ litros acima da tabela (+5%). Na conferência: preço/litro acima da tabela, litros da foto ≠ digitado, litros acima do tanque, valor da bomba ≠ digitado, km/l fora da faixa.
- Conferente: Aprovar (com litros e valor da foto), Pedir correção (volta para o motorista com a mensagem) ou Recusar (com motivo). Tudo fica no histórico do registro.

## Como colocar no ar
1. **Supabase** (projeto Sistema-Frota_SupaBase) → SQL Editor → cole e rode, na ordem, `supabase/migrations/0001_combustivel.sql`, `0002_litros_motorista.sql`, `0003_offline.sql` e `0004_permissoes.sql` (cada uma uma única vez; a 0004 pode ser repetida).
   Para testar com dados fictícios, rode também `supabase/seed_combustivel_exemplo.sql` (só no banco de teste).
2. **Conferente:** Authentication → Users → Add user → e-mail `carolina@usuarios.arizona.local` (ou um e-mail real) e senha. Depois, no SQL Editor:
   ```sql
   insert into comb_conferentes (user_id, nome)
   select id, 'Carolina' from auth.users where email = 'carolina@usuarios.arizona.local';
   ```
   Na tela de login basta digitar `carolina` (o sistema completa o e-mail interno).
3. **Vercel** → Add New Project → importe `Bruno-Dias-Rezende/sistema-ttz` → Environment Variables:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://biytifmizswhcxfxdmnu.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = Supabase → Project Settings → API Keys → anon / publishable
   - `SUPABASE_SERVICE_ROLE_KEY` = service_role / secret (**nunca** com `NEXT_PUBLIC_`)
4. Mande para os motoristas o link `https://<seu-projeto>.vercel.app/m/combustivel`. No celular: menu do navegador → "Adicionar à tela inicial" cria o ícone.

## Rodar no computador
```bash
npm install
cp .env.example .env.local   # preencha as chaves
npm run dev                  # http://localhost:3000
npm run demo                 # gera demo/dist/index.html (protótipo com dados simulados)
```

## Estrutura
```
supabase/migrations/0001_combustivel.sql   banco: tabelas, regras (funções comb_*), RLS, bucket de fotos
src/app/m/combustivel/                     app do motorista
src/app/conferencia/                       tela do conferente
src/app/api/m/[acao]/route.ts              rotas do motorista (usam a service_role; validam o token do celular)
src/components/combustivel/                telas (AppMotorista, Conferencia)
src/lib/combustivel/                       tipos, chamadas, foto, fila offline
src/lib/marca.ts + src/app/globals.css     marca e cores (Grupo Arizona)
demo/                                      protótipo: mesmas telas com banco simulado
```

## Próximos passos sugeridos
- Painel do gestor: custo por veículo/motorista/posto/mês, km/l e ranking, fechamento por posto.
- Importar a lista real de motoristas, veículos e postos (planilha → cadastro).
- Leitura do QR Code da NFC-e para conferir litros, valor e CNPJ sozinho.
