# Blueprint Revisado — Gestão Capitular | 8 de Abril

> **Perspectivas**: Senior Software Architect · Staff Backend Engineer · Database Engineer · Application Security Engineer · QA Engineer  
> **Metodologia**: **De Dentro para Fora (Inside-Out)** — Testes de caracterização → Núcleo de Dados, RLS e Integridade Financeira → Contratos Backend → Infraestrutura/Deploy → Experiência Web/Mobile.  
> **Escopo**: Documento de planejamento técnico. Nenhuma alteração em código-fonte, banco de produção ou configuração de deploy foi aplicada.

---

## 1. Contexto Estratégico & Classificação de Achados

### Invariantes Arquiteturais a Preservar
1. **Isolamento multi-capítulo via PostgreSQL RLS**: `Database.scoped` (`apps/api/src/database.ts`, linhas 19–30) configura `app.chapter_id` por transação (`set_config(..., true)`), e `apps/api/prisma/migrations/20261118010000_initial/migration.sql` (linhas 513–548) habilita RLS nas 18 tabelas de negócio.
2. **Menor privilégio no PostgreSQL**: `capitular_migrator` detém o schema; `capitular_app` não possui `UPDATE`/`DELETE` em `LedgerTransaction`, `LedgerEntry`, `PaymentAllocation`, `AccountOpening`, `AuditLog`, `MemberStatusHistory` e `ChargeAdjustment` (`migration.sql`, linhas 549–551).
3. **Livro-razão append-only com `Prisma.Decimal`**: Operações financeiras usam `Prisma.Decimal(14,2)` na API (`apps/api/src/finance.ts`, linhas 10–26); web e mobile usam `Number()` apenas para formatação BRL e checagem `> 0` (`apps/web/app/api-client.ts`, linha 18; `apps/mobile/App.tsx`, linha 14). Estornos criam `REVERSAL` vinculada a `reversalOf` e transações exigem `idempotencyKey` + `requestHash`.
4. **Sessões e logs seguros**: Senhas com `argon2id`, tokens opacos com `sha256`, cookie `HttpOnly` + `SameSite=Strict` (`apps/api/src/auth.ts`, linhas 12–54) e tratamento global de exceções sem vazamento de stack/PII (`apps/api/src/main.ts`, linhas 16–27).
5. **Acessibilidade base na Web**: `skip-link`, `aria-live`, `focus-visible`, `role="alert"` e alvos de `44px` em `apps/web/app/globals.css` (linhas 3–18).

### Classificação Rigorosa dos Achados

| Categoria | Achado | Evidência |
| :--- | :--- | :--- |
| **Problema Comprovado** | Pagamento mobile falha com `422` por não enviar `externalPaymentVerified: true` nem exibir `fields` | `apps/mobile/App.tsx` (linha 80), `apps/mobile/api.ts` (linha 16), `apps/api/src/finance.ts` (linha 16) |
| **Problema Comprovado** | `prisma generate` (`prebuild`) falha sem `MIGRATION_DATABASE_URL` | `apps/api/prisma.config.ts` (linha 5) |
| **Problema Comprovado** | Índice parcial `monthly_charge_unique` não filtra `WHERE "cancelled" = false`; cancelar mensalidade impedirá reemissão no mesmo mês | `apps/api/prisma/migrations/20261118010000_initial/migration.sql` (linha 512) |
| **Problema Comprovado** | `EventStatus.CLOSED` e `Charge.cancelled` existem no schema/UI mas não possuem transição na API | `apps/api/src/chapter.ts` (linha 186), `apps/api/src/finance.ts` (linhas 21–26) |
| **Problema Comprovado** | `page.tsx` baixa todas as páginas de `/members` em loop, anulando paginação da API; `GET /charges` não pagina nem filtra | `apps/web/app/page.tsx` (linhas 116–121), `apps/api/src/finance.ts` (linhas 158–164) |
| **Problema Comprovado** | `apps/mobile/package.json` tem dependência circular `"gestao-capitular": "file:../.."` | `apps/mobile/package.json` (linha 18) |
| **Risco Potencial** | `User` e `Session` não têm RLS na migration; `UsersController.list` roda fora de `db.scoped` (sem BOLA ativa hoje pois filtra `chapterId`, mas falta defesa em profundidade) | `migration.sql` (linhas 513–548), `apps/api/src/auth.ts` (linhas 88–91) |
| **Risco Potencial** | `balances()` e `dashboard()` trazem todas as linhas de `LedgerEntry` e `Charge` para memória Node.js (risco de heap/latência com crescimento do histórico) | `apps/api/src/finance.ts` (linhas 54–57 e 224–233) |
| **Risco Potencial** | Sem `trust proxy`, `ThrottlerGuard` na Vercel enxerga IP do proxy; storage em memória não compartilha entre instâncias serverless | `apps/api/src/main.ts` (linhas 29–44) |
| **Risco Potencial** | `WEB_ORIGIN` único quebra em múltiplos domínios/previews; `integration.cjs` executa `DROP DATABASE` usando `.env.admin` sem trava contra host remoto | `apps/api/src/auth.ts` (linhas 26–45), `apps/api/scripts/integration.cjs` (linhas 14–207) |
| **Risco Potencial** | Faltam constraints SQL para `ChargeAdjustment.delta <> 0` e `LedgerTransaction.reversalOf <> id`; `requestHash` de `payment` é sensível à ordem do array `allocations` | `migration.sql` (linhas 505–511), `apps/api/src/finance.ts` (linha 124) |
| **Melhoria Evolutiva** | Troca/reset de senha, `GET /audit` + tela de auditoria, manutenção de contas/categorias/reuniões, unificação *Ritualística* + *Frequência*, modularização de `page.tsx`, relatórios CSV, portabilidade scripts e CI | `apps/web/app/page.tsx`, `apps/web/app/ritual-calendar.tsx` |

---

## 2. Matriz de Riscos

| ID | Área | Classificação | Severidade | Probabilidade | Evidência | Mitigação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **R-01** | Mobile / Pagamentos | Problema Comprovado | Alta | Certa (100%) | `apps/mobile/App.tsx` (linha 80) | Exigir confirmação no modal mobile + enviar `externalPaymentVerified: true` |
| **R-02** | Build / Credenciais | Problema Comprovado | Alta | Alta | `apps/api/prisma.config.ts` (linha 5) | Nunca expor `MIGRATION_DATABASE_URL` em Preview/runtime; desacoplar `prisma generate` |
| **R-03** | Integridade Financeira | Problema Comprovado | Alta | Média | `migration.sql` (linha 512) | Alterar `monthly_charge_unique` para `WHERE "kind" = 'MENSALIDADE' AND "cancelled" = false` antes de cancelar cobranças |
| **R-04** | Performance SQL | Risco Potencial | Média | Média | `apps/api/src/finance.ts` (linhas 54–57) | Agregar em CTEs/subqueries separadas (sem multi-join fan-out) e validar com `EXPLAIN ANALYZE` |
| **R-05** | Segurança / RLS | Risco Potencial | Média | Baixa | `apps/api/src/auth.ts` (linhas 88–91) | Escopar `UsersController.list` em `db.scoped`, verificar `rolsuper=false`/`rolbypassrls=false` e avaliar RLS em `User`/`Session` |
| **R-06** | Infra / Proxy | Risco Potencial | Média | Média | `apps/api/src/main.ts` (linhas 29–44) | Configurar `trust proxy` conforme topologia Vercel; não adicionar Redis sem métrica real de abuso |
| **R-07** | QA / Segurança Operacional | Risco Potencial | Alta | Baixa | `apps/api/scripts/integration.cjs` (linha 14) | Bloquear execução de `integration.cjs` se o host de `.env.admin` não for local/descartável |

---

## 3. Mapa de Dependências entre Tarefas

```mermaid
flowchart LR
  T01["T-01 Testes de Caracterização"] --> T04["T-04 Desacoplar prisma.config.ts"]
  T01 --> T05["T-05 Invariantes DB e Indice Charge"]
  T01 --> T06["T-06 Agregações SQL sem Fan-Out"]
  T01 --> T07["T-07 Idempotência e Concorrência"]
  T02["T-02 Fix Mobile Pagamento + Pkg"] --> T16["T-16 Contratos API/Web/Mobile"]
  T04 --> T11["T-11 Vercel Proxy, Host e Rewrites"]
  T05 --> T08["T-08 Event CLOSED e Charge Cancel"]
  T09["T-09 RLS User/Session e Sessões"] --> T10["T-10 Senha, Reset e GET /audit"]
  T06 --> T13["T-13 Paginação /charges e /members/options"]
  T13 --> T15["T-15 Modularização Web e UX"]
  T10 --> T15
  T08 --> T15
  T11 --> T12["T-12 CORS/CSRF Multi-Origem"]
  T14["T-14 Manutenção Contas/Cat/Reuniões"] --> T15
  T15 --> T17["T-17 Jornadas E2E"]
  T17 --> T18["T-18 Portabilidade Scripts e CI"]
```

---

## 4. Estratégia de Testes *(Pré-requisito por Fase)*

Nenhuma fase é considerada concluída sem que seus respectivos testes passem em PostgreSQL real local/descartável:

1. **Testes de Caracterização (Fase 0 — antes de alterar código crítico)**: congelam o comportamento atual de `chargeState`, `transition`, `payment`, `reverse`, `importMembers` e isolamento RLS.
2. **Testes Unitários**: regras puras de domínio (precisão `Decimal`, `chargeState`, validação Zod, normalização de `allocations`, helper `isAllowedOrigin`).
3. **Testes de Integração (PostgreSQL Real)**: constraints SQL (`CHECK`, índice parcial `monthly_charge_unique`), agregações SQL vs cálculo em memória (equivalência exata de centavos), `EXPLAIN ANALYZE` em queries financeiras.
4. **Testes de Isolamento Multi-Capítulo & Autorização (RBAC / IDOR / BOLA)**: confirmar que `capitular_app` tem `rolsuper = false` e `rolbypassrls = false`; garantir `403`/`422` ao tentar acessar recursos de outro capítulo ou operar sem perfil permitido (incluindo `UsersController.list`, `GET /audit`, `MEMBER` em `GET /charges`).
5. **Testes de Concorrência Financeira & Idempotência**: duas requisições simultâneas (`Promise.all`) pagando a mesma cobrança, estorno concorrente, cancelamento concorrente ao pagamento e retry com `Serializable` (`P2034`); replay idempotente com `allocations` reordenadas.
6. **Testes de Contrato & Jornadas Críticas**: validar payloads entre API, Web (`apps/web/app/api-client.ts`) e Mobile (`apps/mobile/api.ts`) + smoke E2E (login → cobrança → pagamento → estorno → relatório).

---

## 5. Estratégia de Infraestrutura, Migrations, Backup e Rollback

- **Segregação de Ambientes**:
  - **Development**: PostgreSQL local ou branch isolada no Neon. Nunca usar credenciais de produção.
  - **Preview (Vercel)**: Banco branch efêmera/isolada com `DATABASE_URL` (`capitular_app`). **Nunca** injetar `MIGRATION_DATABASE_URL` (`capitular_migrator`) no runtime ou no build de Preview.
  - **Production (Vercel)**: `DATABASE_URL` (`capitular_app`) e `WEB_ORIGIN` explícito; `MIGRATION_DATABASE_URL` (`capitular_migrator`) usada exclusivamente em etapa controlada de deploy/migração.
- **Backup & Restauração**: Antes de qualquer migration em produção, executar snapshot/branch no Neon (PITR) ou `pg_dump -Fc` fora do repositório.
- **Migrations Compatíveis (Expand-and-Contract)**:
  - Adicionar colunas/índices sem travar leituras; em índices parciais (`monthly_charge_unique`), criar o novo índice ou executar em janela curta com rollback SQL explícito (`DROP INDEX` / recriação do anterior).
  - Nunca rodar `prisma migrate reset` ou `DROP` em ambientes compartilhados.
- **Critérios de Interrupção e Rollback de Deploy**:
  - Abortar promoção se `prisma migrate deploy` falhar, se `GET /auth/me` retornar `500` ou se smoke de login/dashboard falhar.
  - Rollback de aplicação via redeploy/rollback instantâneo na Vercel; rollback de banco via restauração de branch/snapshot Neon (nunca editar migration já aplicada em produção).

---

## 6. Roadmap Incremental (Metodologia Inside-Out)

### Fase 0 — Pré-requisito de Segurança QA & Desbloqueio Imediato (P0)

#### `T-01` — Suíte de Testes de Caracterização e Trava de Segurança no `integration.cjs`
- **Prioridade**: `P0` · **Classificação**: Pré-requisito QA / Risco Potencial (`R-07`)
- **Problema**: Apenas 1 teste unitário existe (`apps/api/src/finance.test.ts`); `apps/api/scripts/integration.cjs` (linhas 14–207) usa `.env.admin` para `CREATE/DROP DATABASE` sem checar se o host é local.
- **Solução**: Adicionar guarda que recusa executar `integration.cjs` fora de `127.0.0.1`/`localhost` e criar testes de caracterização cobrindo `chargeState`, `payment`, `reverse`, `batch` e `transition`.
- **Arquivos**: `apps/api/scripts/integration.cjs`, `apps/api/src/finance.test.ts`.
- **Dependências**: Nenhuma · **Complexidade**: Média · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: Execução de `npm test` + validação da trava recusando host não-local.
- **Aceite**: Caracterização passa 100% antes de qualquer refatoração no núcleo; host remoto aborta com exit code != 0.
- **Rollback**: Reverter commit de teste.

#### `T-02` — Corrigir Pagamento Mobile (`422`) e Remover Dependência Circular
- **Prioridade**: `P0` · **Classificação**: Problema Comprovado (`R-01`)
- **Problema**: `apps/mobile/App.tsx` (linha 80) não envia `externalPaymentVerified: true`; `apps/mobile/api.ts` (linha 16) ignora `result.fields`; `apps/mobile/package.json` (linha 18) referencia `"gestao-capitular": "file:../.."`.
- **Solução**: Adicionar confirmação explícita no fluxo `pay(r)` (enviando `externalPaymentVerified: true` somente quando confirmada), concatenar `fields` no `ApiError` e remover a dependência circular.
- **Arquivos**: `apps/mobile/App.tsx`, `apps/mobile/api.ts`, `apps/mobile/package.json`.
- **Dependências**: Nenhuma · **Complexidade**: Baixa · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: `npm run typecheck --prefix apps/mobile` e teste de contrato de payload de `POST /payments`.
- **Aceite**: Pagamento no mobile retorna `201` quando confirmado e exibe erro detalhado quando rejeitado.
- **Rollback**: Reverter commit mobile.

#### `T-03` — Desacoplar `prisma generate` de `MIGRATION_DATABASE_URL` e Flexibilizar `Database`
- **Prioridade**: `P0` · **Classificação**: Problema Comprovado (`R-02`)
- **Problema**: `apps/api/prisma.config.ts` (linha 5) quebra `prisma generate` sem `MIGRATION_DATABASE_URL`. `apps/api/src/database.ts` (linhas 7–14) depende de `cwd` para `.env` e usa `username !== 'capitular_app'` como checagem rígida (lembrando: o controle de segurança real está nos privilégios do PostgreSQL, `NOSUPERUSER` e `NOBYPASSRLS`, não no nome do usuário).
- **Solução**: Fallback seguro em `prisma.config.ts` quando `MIGRATION_DATABASE_URL` estiver ausente (mantendo trava estrita em `apps/api/src/bootstrap-admin.ts`, linhas 11–12); em `database.ts`, permitir `APP_DB_USER` configurável (default `capitular_app`), bloquear `capitular_migrator`/`postgres` e resolver `.env` via `__dirname` com fallback para `cwd`.
- **Arquivos**: `apps/api/prisma.config.ts`, `apps/api/src/database.ts`.
- **Dependências**: `T-01` · **Complexidade**: Baixa · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: `npm run db:generate && npm run build` sem `MIGRATION_DATABASE_URL` no shell; boot da API da raiz e de `apps/api`.
- **Aceite**: Build passa em Preview/local sem credencial de migração; boot recusa `capitular_migrator`.
- **Rollback**: Reverter commit em `prisma.config.ts`/`database.ts`.

> **Definition of Done — Fase 0**: `npm run db:generate`, `npm test`, `npm run build` e `npm run typecheck --prefix apps/mobile` passam sem `MIGRATION_DATABASE_URL`; trava do `integration.cjs` validada.

---

### Fase 1 — Anel 1: Núcleo de Dados, Invariantes Financeiras e RLS (P1)

#### `T-04` — Invariantes SQL Financeiras e Correção do Índice `monthly_charge_unique`
- **Prioridade**: `P1` · **Classificação**: Problema Comprovado / Risco Potencial (`R-03`)
- **Problema**: `migration.sql` (linha 512) define `monthly_charge_unique` sem `AND "cancelled" = false`, bloqueando reemissão após cancelamento. Além disso, faltam `CHECK ("delta" <> 0)` em `ChargeAdjustment` e `CHECK ("reversalOf" IS NULL OR "reversalOf" <> "id")` em `LedgerTransaction`.
- **Solução**: Nova migration atualizando `monthly_charge_unique` para `WHERE "kind" = 'MENSALIDADE' AND "cancelled" = false` e adicionando os `CHECK` constraints citados.
- **Arquivos**: Nova migration em `apps/api/prisma/migrations/`.
- **Dependências**: `T-01` · **Complexidade**: Média · **Risco de regressão**: Médio (migration em índice único).
- **Testes obrigatórios**: Teste de integração criando mensalidade → cancelando → reemitindo no mesmo mês; teste validando rejeição de `delta = 0` e auto-estorno no PostgreSQL.
- **Aceite**: Constraints ativas no PostgreSQL e validadas em integração.
- **Rollback**: Migration reversa restaurando o índice anterior (se não houver mensalidades canceladas duplicadas).

#### `T-05` — Agregações Financeiras em PostgreSQL (Sem Fan-Out e com `EXPLAIN ANALYZE`)
- **Prioridade**: `P1` · **Classificação**: Risco Potencial (`R-04`)
- **Problema**: `balances()` e `dashboard()` (`apps/api/src/finance.ts`, linhas 54–57 e 224–233) carregam todas as `LedgerEntry` e `Charge` para memória Node.js.
- **Nota técnica**: SQL `GROUP BY` ainda lê `O(N)` entradas no banco, mas reduz tráfego de rede, serialização e heap Node.js de `O(N)` registros para `O(C)` contas / 1 escalar. **Atenção crítica**: agregar `PaymentAllocation` e `ChargeAdjustment` em CTEs/subqueries separadas antes de juntar com `Charge` para evitar multiplicação cartesiana (fan-out) de valores.
- **Solução**: Usar `groupBy` em `LedgerEntry` para `balances()` e query SQL com CTEs separadas em `dashboard()` respeitando `Decimal(14,2)` e RLS.
- **Arquivos**: `apps/api/src/finance.ts`.
- **Dependências**: `T-01` · **Complexidade**: Média · **Risco de regressão**: Alto (cálculo de saldo e a receber).
- **Testes obrigatórios**: Teste comparando saída da agregação SQL vs cálculo linha-a-linha em cenário com múltiplas alocações + ajustes + estornos + cobranças canceladas; captura de `EXPLAIN ANALYZE` e métricas (tempo p95 e bytes retornados) antes/depois.
- **Aceite**: Diferença de `0.00` em todos os cenários; sem fan-out; redução mensurável de memória/payload.
- **Rollback**: Feature flag simples ou reversão de commit em `finance.ts`.

#### `T-06` — Concorrência Financeira (`Serializable`) e Normalização de Idempotência
- **Prioridade**: `P1` · **Classificação**: Risco Potencial
- **Problema**: `apps/api/src/finance.ts` (linha 124) calcula `requestHash` com `allocations` na ordem enviada pelo cliente (retry reordenado gera `409`). Concorrência sob `Serializable` já faz retry até 3 tentativas em `apps/api/src/database.ts` (linhas 20–28), mas não há testes de corrida real.
- **Solução**: Ordenar `allocations` por `chargeId` antes de gerar `requestHash` e criar suíte de concorrência real.
- **Arquivos**: `apps/api/src/finance.ts`.
- **Dependências**: `T-01`, `T-04` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Pagamentos simultâneos (`Promise.all`) sobre a mesma cobrança garantindo que a soma alocada nunca excede o saldo; estorno concorrente a pagamento; retry idempotente com `allocations` reordenadas.
- **Aceite**: Nenhuma condição de corrida viola saldo `>= 0`; retry reordenado retorna a transação original (`200`/`201` idempotente).
- **Rollback**: Reverter ordenação em `finance.ts`.

#### `T-07` — Completar Transições `EventStatus.CLOSED` e `Charge.cancelled`
- **Prioridade**: `P1` · **Classificação**: Problema Comprovado
- **Problema**: `EventStatus.CLOSED` não é aceito em `apps/api/src/chapter.ts` (linha 186) e não existe endpoint para cancelar `Charge`.
- **Solução**: Aceitar `EventStatus.CLOSED` em `POST /events/:id/status` e criar `POST /charges/:id/cancel` (transação `Serializable`, exige `reason`, bloqueia se `paid > 0`, audita `CANCEL`).
- **Arquivos**: `apps/api/src/chapter.ts`, `apps/api/src/finance.ts`.
- **Dependências**: `T-04`, `T-06` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Integração para encerrar evento (bloqueando lançamentos posteriores), cancelar cobrança sem pagamento, rejeitar cancelamento com pagamento líquido `> 0`, permitir após estorno.
- **Aceite**: Invariantes preservadas sob concorrência e registradas em `AuditLog`.
- **Rollback**: Reverter endpoints.

#### `T-08` — Defesa em Profundidade em `User`/`Session` e Ciclo de Vida de Sessões
- **Prioridade**: `P1` · **Classificação**: Risco Potencial (`R-05`)
- **Problema**: `User` e `Session` não possuem RLS na migration (`db.scoped()` sozinho não tem efeito sobre elas); `UsersController.list` roda fora de `db.scoped`; sessões expiradas/revogadas não são podadas.
- **Solução**: Escopar `UsersController.list` em `db.scoped` + `requireCurrentAdmin`; verificar em teste `rolsuper = false` e `rolbypassrls = false` para `capitular_app`; avaliar RLS em `User` (com função/política segura para login) ou documentar isolamento explícito por `chapterId`; adicionar limpeza de sessões expiradas/revogadas antigas.
- **Arquivos**: `apps/api/src/auth.ts`, eventual migration.
- **Dependências**: `T-01` · **Complexidade**: Média · **Risco de regressão**: Alto (fluxo de login).
- **Testes obrigatórios**: Testes de isolamento entre capítulos (IDOR/BOLA em `users`, `members`, `charges`, `meetings`, `transactions`) e verificação de privilégios `capitular_app` no PostgreSQL.
- **Aceite**: Zero acesso cruzado entre capítulos; login e `UsersController` 100% funcionais.
- **Rollback**: Reverter migration/alterações em `auth.ts`.

> **Definition of Done — Fase 1**: Invariantes financeiras no PostgreSQL, agregações SQL validadas com `EXPLAIN ANALYZE` sem fan-out, testes de concorrência `Serializable` e isolamento multi-capítulo verdes.

---

### Fase 2 — Anel 2: Contratos Backend, Segurança & Observabilidade (P1–P2)

#### `T-09` — Troca/Reset de Senha, Auditoria de Auth e `GET /audit`
- **Prioridade**: `P1` · **Classificação**: Melhoria Evolutiva / Segurança
- **Problema**: Não há troca de senha pelo usuário, reset pelo `ADMIN`, log de `LOGIN`/`LOGIN_FAILED`/`LOGOUT` nem endpoint de consulta ao `AuditLog`.
- **Solução**: Implementar `POST /auth/password` (revoga outras sessões), `POST /users/:id/reset-password` (`ADMIN` com `requireCurrentAdmin`, revoga todas as sessões do alvo), auditoria de login/logout (sem PII sensível/senhas) e `GET /audit` paginado para `ADMIN`, `MASTER_COUNCILOR` e `ADVISOR`.
- **Arquivos**: `apps/api/src/auth.ts`, novo módulo/controller de auditoria.
- **Dependências**: `T-08` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Testes RBAC (`403` para perfis não autorizados), revogação imediata de sessões após troca/reset, ausência de senhas/tokens em `AuditLog` e logs.
- **Aceite**: Sessões antigas invalidadas na troca/reset; auditoria paginada e isolada por capítulo.
- **Rollback**: Reverter rotas novas.

#### `T-10` — Paginação/Filtros em `GET /charges`, `GET /members/options` e Manutenção de Cadastros
- **Prioridade**: `P2` · **Classificação**: Problema Comprovado / Melhoria Evolutiva
- **Problema**: `GET /charges` não pagina nem filtra; falta endpoint leve para selects de membros; `Account`, `Category` e `Meeting` não têm edição/desativação.
- **Solução**: Paginar e filtrar `GET /charges` (`page`, `status`, `termId`, `competence`, `memberId`), criar `GET /members/options` (`id`, `name`, `activity`) e endpoints seguros de edição/desativação de `Account`, `Category` e `Meeting`.
- **Arquivos**: `apps/api/src/finance.ts`, `apps/api/src/members.ts`, `apps/api/src/chapter.ts`.
- **Dependências**: `T-05`, `T-07` · **Complexidade**: Média · **Risco de regressão**: Médio (contrato de `GET /charges` se mudar formato de resposta).
- **Testes obrigatórios**: Testes de paginação/filtros e contrato compatível com Web e Mobile.
- **Aceite**: Nenhuma consulta de listagem retorna volume ilimitado.
- **Rollback**: Manter compatibilidade ou reverter commit.

> **Definition of Done — Fase 2**: Todos os novos endpoints cobertos por testes de RBAC, isolamento e contrato.

---

### Fase 3 — Anel 3: Infraestrutura & Deploy Vercel (P0–P1)

#### `T-11` — `trust proxy`, `API_HOST`, Observabilidade de Logs e Rewrites
- **Prioridade**: `P0` · **Classificação**: Risco Potencial (`R-06`)
- **Problema**: `apps/api/src/main.ts` (linhas 24–44) não configura `trust proxy`, usa `127.0.0.1` como fallback de `API_HOST` e loga apenas `error.name`. `apps/web/next.config.ts` (linha 2) duplica rewrite com `vercel.json` (linhas 13–26).
- **Solução**: Configurar `trust proxy` (`1`) conforme topologia Vercel; usar `0.0.0.0` em produção para `API_HOST`; incluir `requestId` e rota nos logs de erro mantendo sanitização contra segredos/PII; restringir rewrite de `next.config.ts` para dev local (`VERCEL !== '1'`). **Não** adicionar Redis sem evidência real de abuso.
- **Arquivos**: `apps/api/src/main.ts`, `apps/web/next.config.ts`.
- **Dependências**: `T-03` · **Complexidade**: Baixa · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: Build web + API e verificação de headers/logs em requisição de erro simulada.
- **Aceite**: Rate-limit identifica IP cliente atrás de proxy; logs sem stack/PII; rewrites sem conflito.
- **Rollback**: Reverter `main.ts` / `next.config.ts`.

#### `T-12` — CORS e CSRF Multi-Origem Estrita
- **Prioridade**: `P1` · **Classificação**: Risco Potencial
- **Problema**: `apps/api/src/main.ts` (linha 40) e `apps/api/src/auth.ts` (linhas 26–45) comparam `Origin` com uma única string `WEB_ORIGIN`.
- **Solução**: Helper `isAllowedOrigin(origin)` validando contra lista explícita separada por vírgula em `WEB_ORIGIN` (sem wildcards amplos).
- **Arquivos**: `apps/api/src/common.ts`, `apps/api/src/main.ts`, `apps/api/src/auth.ts`.
- **Dependências**: `T-11` · **Complexidade**: Baixa · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Testes unitários de `isAllowedOrigin` + integração rejeitando origem não autorizada com `403`.
- **Aceite**: Origens autorizadas funcionam; origens externas bloqueadas em CORS e mutations sem Bearer.
- **Rollback**: Reverter helper.

> **Definition of Done — Fase 3**: Builds Vercel-ready validados sem `MIGRATION_DATABASE_URL`, CORS/CSRF testados contra origens autorizadas e não autorizadas.

---

### Fase 4 — Anel 4: Experiência Web & Mobile (P2)

#### `T-13` — Eliminar Fetch em Cascata no Web e Integrar Novos Contratos
- **Prioridade**: `P2` · **Classificação**: Problema Comprovado
- **Problema**: `apps/web/app/page.tsx` (linhas 116–121) baixa todas as páginas de `/members` e `memberOptions` em loop.
- **Solução**: Usar paginação real na aba *Irmãos* e consumir `GET /members/options` nos formulários; adaptar *Cobranças* para paginação/filtros e botões *Cancelar cobrança* / *Encerrar evento*.
- **Arquivos**: `apps/web/app/page.tsx`.
- **Dependências**: `T-07`, `T-10` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Contrato Web-API e jornada de paginação/filtros.
- **Aceite**: Apenas 1 requisição por página na listagem de irmãos e cobranças.
- **Rollback**: Reverter commit frontend.

#### `T-14` — Unificação UX (*Ritualística* + *Frequência*), Confirmações, Relatórios e Auditoria
- **Prioridade**: `P2` · **Classificação**: Melhoria Evolutiva (UX)
- **Problema**: `Ritualística` e `Frequência` operam sobre `Meeting` em abas separadas; ações irreversíveis não pedem confirmação com resumo de impacto; falta exportação CSV e tela de auditoria.
- **Solução**: Botão *Presença* direto no card de `apps/web/app/ritual-calendar.tsx` (linhas 57–65); confirmação explícita em passagem de gestão, estorno, cancelamento e encerramento de mandato; filtros + CSV em *Relatórios*; visão de *Auditoria*.
- **Arquivos**: `apps/web/app/ritual-calendar.tsx`, `apps/web/app/page.tsx`.
- **Dependências**: `T-09`, `T-13` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: Jornada E2E de reunião + presença + resumo e confirmação de ações críticas.
- **Aceite**: Fluxo de reunião concluído sem trocar de aba; acessibilidade preservada.
- **Rollback**: Reverter commit frontend.

#### `T-15` — Modularização Incremental de `page.tsx`, Tipagem Forte e URL Sync
- **Prioridade**: `P2` · **Classificação**: Melhoria Evolutiva
- **Problema**: `apps/web/app/page.tsx` concentra 10 módulos e `apps/web/app/components.tsx` (linha 5) usa `Row = Record<string, any>`.
- **Solução**: Extrair componentes por domínio, tipar DTOs e sincronizar aba ativa na query/hash da URL.
- **Arquivos**: `apps/web/app/*`.
- **Dependências**: `T-14` · **Complexidade**: Média · **Risco de regressão**: Médio.
- **Testes obrigatórios**: `next build` (strict TS) + smoke E2E navegando e usando Voltar/F5.
- **Aceite**: Zero `any` em novos DTOs; F5 preserva seção ativa.
- **Rollback**: Reverter refatoração de UI.

> **Definition of Done — Fase 4**: Jornadas principais validadas em E2E, `next build` sem erros de tipo e mobile/web alinhados aos contratos da API.

---

### Fase 5 — Qualidade Contínua, Portabilidade & CI (P3)

#### `T-16` — Portabilidade Linux/macOS/Windows dos Scripts
- **Prioridade**: `P3` · **Classificação**: Melhoria Evolutiva
- **Problema**: `scripts/provision-db.cjs` (linha 12), `scripts/create-admin.ps1` e `apps/api/scripts/integration.cjs` (linhas 33–34) assumem caminhos Windows.
- **Solução**: Resolver `psql`/`pg_dump` e Chrome/Chromium via `PATH` em Linux/macOS com fallback Windows, e adicionar `scripts/create-admin.cjs`.
- **Arquivos**: `scripts/provision-db.cjs`, `apps/api/scripts/integration.cjs`, `scripts/create-admin.cjs`.
- **Dependências**: `T-01` · **Complexidade**: Baixa · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: Execução do `integration.cjs` em Linux e Windows.
- **Aceite**: Scripts operam em ambos os SOs.
- **Rollback**: Reverter commit de scripts.

#### `T-17` — Lint, Typecheck Global e GitHub Actions CI
- **Prioridade**: `P3` · **Classificação**: Melhoria Evolutiva
- **Problema**: Ausência de pipeline automatizado executando `db:generate`, `typecheck`, `test` e `build`.
- **Solução**: Adicionar script `typecheck` na raiz e workflow `.github/workflows/ci.yml` com serviço PostgreSQL efêmero para rodar testes de integração reais em PRs.
- **Arquivos**: `package.json`, `.github/workflows/ci.yml`.
- **Dependências**: `T-16` · **Complexidade**: Baixa · **Risco de regressão**: Baixo.
- **Testes obrigatórios**: Execução completa do workflow em PR de teste.
- **Aceite**: CI verde bloqueando merge em caso de falha.
- **Rollback**: Remover/desabilitar workflow.

> **Definition of Done — Fase 5**: Scripts portáveis e CI executando testes unitários, integração PostgreSQL, typecheck e build automaticamente.

---

## 7. Checklist de Validação Final & Definition of Done Global

- [ ] `npm run db:generate && npm test && npm run build` passam sem `MIGRATION_DATABASE_URL` no ambiente.
- [ ] `npm run typecheck --prefix apps/mobile` passa sem erros e pagamento mobile confirmado retorna `201`.
- [ ] `capitular_app` confirmado no PostgreSQL com `rolsuper = false`, `rolbypassrls = false` e RLS ativo.
- [ ] Testes de concorrência (`Serializable`), idempotência, isolamento multi-capítulo e RBAC aprovados em PostgreSQL real.
- [ ] `EXPLAIN ANALYZE` e comparativo de latência/memória registrados para `balances()` e `dashboard()`.
- [ ] Ambientes `Development`, `Preview` e `Production` segregados, sem `MIGRATION_DATABASE_URL` em runtime/Preview.

**Definition of Done Global**: Todas as fases de 0 a 5 concluídas com seus respectivos testes verdes em PostgreSQL real, zero regressão de regras financeiras ou de acessibilidade, build limpo em API/Web/Mobile e documentação/rollback validados.
