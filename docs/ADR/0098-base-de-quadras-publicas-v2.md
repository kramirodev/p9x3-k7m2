# ADR 0098 — Base de quadras públicas v2: local único dono do endereço, esportes N:N, horário presumido, preço e fotos

- **Status:** decisão do dono registrada na conversa de 31/12/2026; ADR aprovada, **implementação pendente** nas issues Q-203, Q-204 e Q-205. Nada foi aplicado no banco live, no código nem no APK por esta ADR.
- **Data:** 2026-12-31
- **Decisores:** responsável pelo produto e equipe técnica.
- **Relaciona:** ADR 0055 (quadra pública gratuita), ADR 0097 (expediente comercial), ADR 0031 (fotos de quadra), ADR 0029 (sem fotos de pessoas), `docs/atual/ARQUITETURA_SIMPLES.md`, `docs/atual/README.md`. Pesquisa de origem: `D:\joga\work\research\ALTERACOES_PROPOSTAS.md` e planilha `quadras_publicas_brasil.xlsx` (v2, 31/12/2026).

## Contexto

O beta está fora do ar até o reset previsto do Render (Q-202/#462, ~01/01/2027). O banco live só tem dados de teste e a carga v1 da pesquisa de quadras públicas do OpenStreetMap: 2.821 `venues` (2.820 públicos + "Arena Teste" privado), 17 `organization_venues` públicas, 3 esportes ativos (futebol, vôlei, futevôlei), 1.419 nomes placeholder "Espaço esportivo público sem nome (OSM …)" e "Arena Demo"/"Arena Demo Centro". **Nenhum dado útil a preservar** foi confirmado pelo dono.

A pesquisa v2 produziu 4.317 quadras públicas com evidência de uso público: 64 esportes canônicos, 2.592 publicáveis no app (têm esporte ativo e janelas), 1.319 só com esporte ainda não suportado, 404 sem modalidade informada, 1.031 multi-esporte, 26 quadras com horário explícito no OSM, 4.288 sem horário, 3 `sunrise-sunset` não conversíveis, 30.194 janelas, 4.272 com via de endereço (4.095 via Nominatim, 177 via OSM direto), 3.248 com bairro, 3.929 com CEP, 43 duplicatas fundidas em 39 grupos (2 casos envolvendo UUIDs já existentes na v1).

O modelo atual tem três problemas para receber a v2:

1. **Endereço duplicado em duas tabelas.** `venues` guarda `city/state/cep/address/lat/lng` e `organization_venues` guarda `city/state/address_line/postal_code/latitude/longitude/timezone` com vínculo opcional `venue_id` (1:1). As duas já divergem e exigem script de sincronização (`sync_addresses.py`). Não há bairro, código IBGE nem fuso em `venues`; a marca de origem/precisão do endereço só existe em `organization_venues`.
2. **Esporte amarrado ao espaço e só ativo.** `venue_sports` aponta para `venue_space_id`; `venue_spaces.format_id` é anulável no ORM, mas as validações de preço/publicação (`validate_space_pricing`/`validate_publication`) exigem esporte e formato **ativos**. Só existem 3 esportes e 3 formatos ativos; um esporte fora do catálogo não pode ser cadastrado e multi-esporte vira vários espaços, um por (esporte, formato).
3. **Sem proveniência, horário presumido nem nome tratado.** Não há de onde veio cada quadra, evidência, horário presumido marcado, nem distinção entre nome original e nome gerado.

A pesquisa propôs alterações em `ALTERACOES_PROPOSTAS.md`; a revisão da coordenação e as decisões do dono fecharam o que segue.

## Decisão

1. **Local único dono da localização.** `venues` é o cadastro canônico do lugar físico e o único dono de endereço, bairro, município/UF, código IBGE, CEP, coordenadas, fuso e origem/precisão do endereço (`geocoding_source`, `geocoding_precision`). `organization_venues` passa a ser o anúncio/unidade publicada: diz que o local está publicado por uma organização, com `status` e `is_public`, aponta para o `venues` (`venue_id`) e para de duplicar endereço/CEP/coordenadas/fuso. O mesmo vale para quadra privada: o local é criado/atualizado em `venues` e o anúncio aponta para ele.
2. **Endereço aproximado.** Endereço vindo do Nominatim (via mais próxima) é exibido com a ressalva de **aproximado**; endereço vindo direto do OSM não leva a ressalva. A origem/precisão fica gravada no local.
3. **Níveis da quadra privada.** Organização → estabelecimento/unidade (`organization_venues`, um por endereço) → espaços/quadras (`venue_spaces`) → esportes, janelas, bloqueios, fechamentos e fotos. A quadra não tem endereço próprio: herda o do estabelecimento; quadras em endereços diferentes são estabelecimentos diferentes da mesma organização. O estabelecimento é criado automaticamente junto com a primeira quadra — não vira burocracia para quem tem uma quadra só — e só aparece de fato quando a organização tem mais de uma unidade.
4. **Proveniência e rastreabilidade.** `venues` (ou tabela satélite) guarda `source`, `source_id`, `source_url`, `collected_at`, `confidence`, `evidence` e `raw_payload` (tags OSM relevantes), com `unique (source, source_id)`. Os IDs OSM fundidos na deduplicação ficam registrados (`merged_source_ids` ou tabela N:1) para a carga incremental não recriar os duplicados. Quadra que sumir do OSM é desativada (soft delete), não apagada.
5. **Esportes e formatos.**
   - Todos os 64 esportes canônicos entram em `sports` com `active=false`; ficam ativos apenas futebol, vôlei e futevôlei. O dono habilita os demais quando quiser (inclusive no jogo real, só os que quiser). Os registros antigos de esporte são reaproveitados/atualizados (mesma linha), sem duplicar.
   - Formatos reais podem ser pré-cadastrados e desligados. É proibido criar formato placeholder/fantasma só para preencher campo. Esporte inativo pode ficar sem formato ativo; formato ativo só é exigido para **publicar** a oferta do esporte no app. As validações de preço e publicação passam a aceitar esporte inativo no cadastro e a ignorar/ocultar as partes inativas na publicação.
   - Esporte é N:N com o local: uma quadra é **um** registro com vários esportes, não uma linha por esporte. Na quadra privada, cada espaço mantém a sua lista de esportes (subconjunto dos esportes do estabelecimento), como já ocorre hoje.
   - **Não existe matriz "esporte interfere com esporte".** O conflito é por espaço + horário: reservar um espaço bloqueia aquele espaço naquele horário para todos os esportes; espaços diferentes não interferem (área compartilhada é modelada como o mesmo espaço).
   - Quadra sem modalidade informada fica fora do app ("modalidade não informada").
6. **Horário e disponibilidade.**
   - Sem `opening_hours` no OSM = presumido livre o dia inteiro, 7 dias, `00:00–23:59` (o tipo `time` não aceita `24:00`), marcado como presumido (`schedule_source`, `horario_status`, flag de presumido, texto bruto `raw_opening_hours`, observação). O horário presumido **aparece normalmente no app**; não há exigência de rótulo visual nesta fase. O cálculo de "aberto agora" e do último horário do dia deve fechar com o fim em 23:59.
   - Horário declarado não conversível (`sunrise-sunset`, 3 quadras) **não** vira 24h: guarda o texto bruto e o status `nao_convertivel`, sem janelas, fora do app.
   - `PH` fechado vira só observação (`horario_obs`); não há calendário de feriados agora; `venue_closures` pode receber exceções pontuais.
   - Horários vindos de voluntários do OSM são aceitos sem verificação. `slot_minutes=60` continua.
7. **Preço.** A fonte de verdade é `venue_availability.price_cents` (vende-se o horário). `venue_spaces.price_cents` vira referência/derivado ou é removido — nunca duas regras. Público = `0`, nunca `NULL`/ausente como "grátis por acidente"; o código não pode usar teste falsy (`if price_cents:`); o preço não varia por esporte.
8. **Nome e exibição.** `name_osm` (bruto) fica separado de `name_source` (`osm`, `generated`, `official`). Quadra sem nome no OSM usa o nome de exibição gerado `Quadra Pública — Bairro/Município` (fallback `Quadra Pública — Município`), **gravado pronto na carga** para busca/ordenação, mantendo origem e nome bruto para regenerar se o bairro mudar. Os placeholders da v1 "Espaço esportivo público sem nome (OSM …)" deixam de existir. Nome pode ser nulo/vazio quando não há nome no OSM.
9. **Fotos.** Quadra pública usa o **fallback ilustrativo** já existente; foto é opcional, podendo vir dos próprios jogadores depois. Quadra privada exige **pelo menos uma foto aprovada para publicar** (rascunho sem foto é permitido; mais fotos depois). Proibido print/screenshot de Google Maps/Street View ou reutilizar imagem de terceiros sem licença. Não será feita agora medição de cobertura em fontes abertas (Wikimedia/Mapillary).
10. **Limpeza dos dados de teste.** "Arena Teste" e "Arena Demo"/"Arena Demo Centro" são removidos na carga v2 (dados de teste; backup pontual já existente). As tabelas vazias (`venue_business_hours`, `venue_closures`, `venue_blackouts`, `venue_photos`, `venue_releases`, `venue_trust_accounts`, `venue_trust_events`) permanecem como roadmap; nenhuma é apagada — `venue_photos` e `venue_closures` passam a ser usadas.
11. **Carga v2 e migração.**
    - Atualizar **no lugar** as 2.820 quadras antigas casadas pelo ID OSM (reaproveitando UUIDs e as linhas antigas de esporte, já com os dados/formatos novos), inserir as novas, apontar as 2 fundidas para as novas, remover os demos e publicar as 2.592 (só com esporte ativo e janelas). Total: 4.317 locais, 64 esportes (3 ativos), 30.194 janelas.
    - Schema e constraints via migração Alembic; loader idempotente (rodar duas vezes não duplica; `unique` funciona; fundidas não voltam), testado em banco de teste com plano de rollback. Nada é aplicado no live por esta ADR.
    - Links de mapa (Google Maps/OSM) são gerados na hora a partir das coordenadas; não guardar URL.
    - Índices/PostGIS: reaproveitar o índice GiST funcional já existente em `venues` (lat/lng) e o índice `(city, state)`; não criar coluna de geografia nova agora. Criar só os índices de apoio das ligações novas e as constraints de integridade: `price_cents >= 0`, `start_time < end_time`, `weekday` 1–7, `slot_minutes` permitido, sem janela sobreposta/duplicada por espaço/dia, e `is_public` só para organização `is_platform`.
12. **Descoberta e app.** Só aparecem quadras publicadas com esporte ativo e janelas: as 1.319 só com esporte inativo e as 404 sem modalidade **não** aparecem. O APK 1.0.6 não muda (sem rebuild). A validação da descoberta acontece depois da carga.
13. **Ordem no calendário.** Nada disso antes da volta do Render (reset ~01/01/2027), deploy e validação real (Q-202/#462). A execução fica nas issues Q-203 (schema/validações), Q-204 (carga) e Q-205 (descoberta/validação), nessa ordem.

## Alternativas consideradas

- **Manter `organization_venues` como dono do endereço com sincronização para `venues`** (sugestão original do documento de pesquisa): rejeitada — duas cópias que já divergem e exigem sincronização permanente.
- **Criar formato placeholder para cada esporte inativo**: rejeitada — dado fantasma que aparece em lista e vira manutenção.
- **Matriz de interferência esporte × esporte**: rejeitada — o conflito já é resolvido por espaço + horário, sem combinação de 64 × 64.
- **Preencher `sunrise-sunset` como 24h**: rejeitada — inventaria horário declarado.
- **Guardar URL de mapa no banco**: rejeitada — dado derivado de lat/lon.
- **Foto por print do Google Maps/Street View ou coleta em fontes abertas agora**: rejeitada — licença, custo/cartão e cobertura; público fica com o fallback ilustrativo.

## Consequências

- `venues` vira o foco de endereço, território, fuso e proveniência; `organization_venues` enxuga a duplicação (migração de dados, ajuste de painel/API e do script de sincronização, que deixa de existir).
- As validações de preço/publicação aceitam esporte inativo no cadastro e exigem formato ativo só para publicar; testes passam a cobrir `price_cents = 0`.
- A descoberta depende de filtrar `sports.active`; as 2.592 publicáveis ficam disponíveis sem tocar no app 1.0.6; as 1.319 só com esporte inativo e as 404 sem modalidade ficam cadastradas e fora do app até o esporte ser habilitado (ou, nas 404, até ter modalidade).
- Horário presumido aparece normalmente no app; a marca de presumido fica no banco para quem quiser usar depois.
- A cauda de 64 esportes tem ruído de OSM (35 esportes com 1–2 quadras; exemplos: hipismo, turfe, rodeio, "socce"); ficam todos desligados e devem ser revisados antes de qualquer habilitação.
- Nada muda em duração de 60 minutos, pagamentos, login/Google, timer de 5 min (desativado) ou APK 1.0.6.
- Riscos: endereço aproximado do Nominatim (mitigado pela ressalva), dependência da volta do Render para validar a descoberta, e a carga in-place das 2.820 quadras antigas (mitigada por serem dados de teste e pelo loader idempotente com teste em banco separado).
