# Blueprint de Melhorias — Gestão Capitular | 8 de Abril

> **Abordagem**: Arquitetura de Software + Especialista Backend + Especialista UX  
> **Metodologia**: **De Dentro para Fora (Inside-Out)** — estabilizamos primeiro o núcleo de dados, invariantes de domínio e contratos da API, para só então blindar infraestrutura/deploy e refinar a experiência Web e Mobile.

---

## 1. Contexto Estratégico & Diagnóstico Inicial

### O que o projeto já faz muito bem (invariantes a preservar)
1. **Isolamento multi-capítulo real no banco**: Uso de PostgreSQL **Row-Level Security (RLS)** via `app.chapter_id` em `apps/api/src/database.ts` (linhas 19–30) e políticas `chapter_scope` em `apps/api/prisma/migrations/20261118010000_initial/migration.sql` (linhas 513–548).
2. **Princípio do menor privilégio no banco**: Separação entre `capitular_migrator` (dono do schema) e `capitular_app` (sem `UPDATE`/`DELETE` em tabelas contábeis e de auditoria: `LedgerTransaction`, `LedgerEntry`, `PaymentAllocation`, `AccountOpening`, `AuditLog`, `MemberStatusHistory`, `ChargeAdjustment`).
3. **Livro-razão append-only e idempotente**: Estornos geram transações `REVERSAL` vinculadas à original (`reversalOf`), e operações financeiras usam `idempotencyKey` + `requestHash` (`apps/api/src/finance.ts`, linhas 42–46).
4. **Segurança de sessão**: Senhas com `argon2id`, tokens opacos com `sha256`, cookie `HttpOnly` + `SameSite=Strict` na web e `Bearer` no mobile (`apps/api/src/auth.ts`, linhas 12–54).
5. **Base sólida de acessibilidade na Web**: `skip-link`, `aria-live`, `focus-visible`, `role="alert"`, `prefers-reduced-motion` e alvos mínimos de `44px` em `apps/web/app/globals.css`.

### Visão da Metodologia de Dentro para Fora

```mermaid
flowchart TB
  subgraph A1["Anel 1 — Núcleo: Domínio, Dados e Invariantes"]
    N1["Agregações SQL e precisão Decimal"]
    N2["Estados completos: Event CLOSED e Charge cancelled"]
    N3["RLS em User/Session e ciclo de sessões"]
  end
  subgraph A2["Anel 2 — Aplicação, Contratos e Segurança Backend"]
    B1["Desacoplar prisma.config.ts e Database"]
    B2["Troca/reset de senha e GET /audit"]
    B3["Paginação real em charges e /members/options"]
    B4["Modularização controller / service / schema"]
  end
  subgraph A3["Anel 3 — Infraestrutura e Deploy Vercel"]
    I1["trust proxy, API_HOST e rate-limit distribuído"]
    I2["CORS e CSRF multi-origem"]
    I3["Alinhamento vercel.json vs next.config.ts"]
  end
  subgraph A4["Anel 4 — Experiência Web/Mobile (UX) e Qualidade"]
    U1["Fix P0 pagamento mobile e remoção de ciclo"]
    U2["Jornada única: Ritualística + Frequência"]
    U3["Confirmações de impacto, Relatórios e Auditoria"]
    U4["Testes, portabilidade Linux/Win e CI"]
  end
  A1 --> A2 --> A3 --> A4
```

### Fotografia Atual do Ambiente (Vercel + Build + Testes)
- **Vercel**: Projeto vinculado a `kauamarques-js-projects/gestao-capitular-8-de-abril`. O ambiente `Development` só tem `VERCEL_OIDC_TOKEN` (que foi o que caiu em `.env` e `.env.local`). As variáveis `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `WEB_ORIGIN` e variáveis do Neon (`DATABASE_POSTGRES_*` / `DATABASE_PG*`) estão em **Production**; em **Preview**, `MIGRATION_DATABASE_URL` e `WEB_ORIGIN` estão ausentes.
- **Build & Testes**: `npm run db:generate` e `npm run build` falham se `MIGRATION_DATABASE_URL` não estiver definida no shell (`apps/api/prisma.config.ts`, linha 5). Com `MIGRATION_DATABASE_URL` definida, `prisma generate`, `npm test` (1 teste unitário em `apps/api/src/finance.test.ts`), `npm run build -w apps/api` e `next build` passam.

---

## 2. Checklist de Preparação (15 min antes de começar amanhã)

- [ ] **Definir banco de desenvolvimento local**:
  - Opção recomendada: criar uma branch de desenvolvimento no Neon (ou usar PostgreSQL local seguindo `.env.example`) e preencher `.env` com `DATABASE_URL` (`capitular_app`) e `MIGRATION_DATABASE_URL` (`capitular_migrator`).
  - Só execute `npx vercel env pull .env --environment=production` se quiser conscientemente apontar o ambiente local para produção.
- [ ] **Completar ambiente Preview na Vercel**: cadastrar `MIGRATION_DATABASE_URL` e `WEB_ORIGIN` também em `Preview` no painel da Vercel (ou via CLI) para evitar falhas de build em PRs/branches.

---

## 3. Anel 1 — Núcleo: Domínio, Dados & Invariantes *(Arquiteto + Backend)*

> **Por que começar aqui**: Regras de negócio e performance de queries definem o teto de confiabilidade do sistema. Corrigir a UI antes do núcleo apenas mascara inconsistências.

- [ ] **1.1 Mover agregações financeiras da memória para o PostgreSQL**
  - **Onde**: `apps/api/src/finance.ts` (linhas 54–57 em `balances` e linhas 224–233 em `dashboard`).
  - **Diagnóstico**: `balances()` carrega **todas** as `LedgerEntry` da história do capítulo para somar em JS; `dashboard()` carrega **todas** as `Charge` com `allocations` e `adjustments`. Em 2–3 anos de uso do capítulo, `GET /dashboard` e `GET /accounts` degradarão linearmente em memória e latência (especialmente crítico em funções serverless com timeout e memória limitados).
  - **Solução**:
    1. Em `balances(tx)`, usar `tx.ledgerEntry.groupBy({ by: ['accountId'], _sum: { amount: true } })` e cruzar com `account.findMany({ include: { openings: true } })`.
    2. Em `dashboard(tx)`, calcular `receivable` via agregação SQL (`$queryRaw` respeitando RLS da transação `tx`) somando `GREATEST(0, c.amount + adj - alloc)` apenas para cobranças `cancelled = false`, sem trazer linhas detalhadas para o Node.
  - **Critério de aceite**: Saldos e `receivable` idênticos (precisão `Decimal(14,2)`) com queries O(número de contas) em vez de O(número de lançamentos).

- [ ] **1.2 Completar transições de estado de `Event` e `Charge`**
  - **Onde**: `apps/api/prisma/schema.prisma` (linhas 35–40), `apps/api/src/chapter.ts` (linhas 184–195) e `apps/api/src/finance.ts` (linhas 21–26).
  - **Diagnóstico**:
    - `EventStatus.CLOSED` existe no enum do Prisma e a UI já bloqueia edição quando `status === 'CLOSED'`, mas `POST /events/:id/status` só aceita `PLANNED`, `ACTIVE` e `CANCELLED`.
    - `Charge.cancelled` existe no schema e em `chargeState()`, mas não há endpoint para cancelar uma cobrança lançada por engano.
  - **Invariantes a garantir**:
    1. Em `POST /events/:id/status`: aceitar `EventStatus.CLOSED`; ao encerrar, impedir novas transações/cobranças no evento (já garantido por `validateEvent`) e registrar `AuditLog`.
    2. Criar `POST /charges/:id/cancel`: exigir `reason`, rodar em transação `Serializable`, bloquear se a cobrança já estiver cancelada ou se possuir pagamento líquido alocado (`paid > 0` — nesse caso exigir estorno prévio), atualizar `cancelled: true` e auditar `CANCEL`.
    3. Criar endpoints de manutenção segura (ativar/desativar/renomear) para `Account` e `Category`, e edição de data/categoria de `Meeting` (bloqueada se `term.closed`).

- [ ] **1.3 Blindar isolamento de `User`/`Session` e ciclo de vida de sessões**
  - **Onde**: `apps/api/src/auth.ts` (linhas 87–91) e `apps/api/prisma/migrations/20261118010000_initial/migration.sql` (linhas 513–551).
  - **Diagnóstico**: `UsersController.list` consulta `this.db.user.findMany` fora de `db.scoped`, e `Session` acumula registros expirados/revogados indefinidamente.
  - **Solução**:
    1. Executar `UsersController.list` dentro de `this.db.scoped(req.actor.chapterId, ...)` validando `requireCurrentAdmin`.
    2. Adicionar limpeza oportunista ou agendada de `Session` com `expiresAt < now()` ou `revokedAt < now() - 30 dias`.

---

## 4. Anel 2 — Aplicação, Contratos & Segurança Backend *(Backend Specialist)*

- [ ] **2.1 Desacoplar geração do Prisma de `MIGRATION_DATABASE_URL` e flexibilizar `Database`**
  - **Onde**: `apps/api/prisma.config.ts` (linha 5) e `apps/api/src/database.ts` (linhas 7–14).
  - **Diagnóstico**: `prisma.config.ts` exige `MIGRATION_DATABASE_URL` até para `prisma generate`, quebrando builds em ambientes sem credencial de migração. Além disso, `Database` exige `username === 'capitular_app'` (rígido para poolers Neon) e usa `resolve(process.cwd(), '../../.env')`.
  - **Solução**:
    1. Em `prisma.config.ts`, usar fallback seguro quando `MIGRATION_DATABASE_URL` não estiver definida para permitir `prisma generate`, mantendo a trava de `capitular_migrator` em `apps/api/src/bootstrap-admin.ts` (linhas 11–12) e scripts de migração.
    2. Em `database.ts`, permitir `APP_DB_USER` configurável (default `'capitular_app'`) e bloquear explicitamente `capitular_migrator`/`postgres`, além de resolver `.env` relativo a `__dirname` com fallback para `process.cwd()`.

- [ ] **2.2 Completar fluxo de credenciais e trilha de auditoria**
  - **Onde**: `apps/api/src/auth.ts`.
  - **Solução**:
    1. `POST /auth/password`: usuário autenticado troca a própria senha (valida senha atual com `verify`, aplica `passwordSchema`, revoga outras sessões do usuário e grava `AuditLog`).
    2. `POST /users/:id/reset-password`: `ADMIN` redefine senha de usuário do mesmo capítulo (com `requireCurrentAdmin`, revoga todas as sessões do alvo e grava `AuditLog`).
    3. Registrar `LOGIN`, `LOGIN_FAILED` (apenas e-mail/motivo, nunca senha/token) e `LOGOUT` em `AuditLog`.
    4. Novo endpoint `GET /audit` (paginado, filtros por `entity`, `action`, `from`, `to`) restrito a `ADMIN`, `MASTER_COUNCILOR` e `ADVISOR`, executando dentro de `db.scoped`.

- [ ] **2.3 Paginação real, filtros e endpoint leve de seleção**
  - **Onde**: `apps/api/src/finance.ts` (linhas 158–164) e `apps/api/src/members.ts` (linhas 42–54).
  - **Diagnóstico**: `GET /charges` retorna tudo sem paginação nem filtros. E no `/members`, o frontend faz loop baixando todas as páginas para popular selects.
  - **Solução**:
    1. Paginar `GET /charges` e aceitar filtros (`status`, `termId`, `competence`, `memberId`).
    2. Criar `GET /members/options` retornando apenas `{ id, name, activity }` ordenado por nome, para uso em dropdowns (`Diretoria`, `Cobranças`, `Configurações`).

- [ ] **2.4 Evolução modular incremental da API**
  - **Onde**: `apps/api/src/{auth,chapter,finance,members}.ts`.
  - **Diagnóstico**: Cada arquivo concentra controller HTTP, schemas Zod, regras de negócio e queries Prisma.
  - **Solução**: Ao tocar em cada módulo nas fases anteriores, extrair gradualmente `*.schemas.ts` e `*.service.ts` para facilitar testes unitários puros sem subir HTTP/Nest.

---

## 5. Anel 3 — Infraestrutura, Deploy Vercel & Confiabilidade *(Arquiteto)*

- [ ] **3.1 Proxy reverso, `API_HOST` e Rate-Limit em Serverless**
  - **Onde**: `apps/api/src/main.ts` (linhas 29–44).
  - **Diagnóstico**: Sem `trust proxy`, o `ThrottlerGuard` atrás da Vercel pode identificar o IP do proxy em vez do cliente real. Além disso, o storage em memória do `ThrottlerModule` não persiste entre invocações/instâncias serverless, e `API_HOST ?? '127.0.0.1'` pode bloquear bind externo caso `API_HOST` falte.
  - **Solução**:
    1. Configurar `trust proxy` (`1`) no adaptador Express em produção.
    2. Usar `process.env.API_HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')`.
    3. Planejar storage compartilhado (Upstash Redis) para `ThrottlerModule` em produção, protegendo especialmente `/auth/login`.

- [ ] **3.2 CORS e validação de `Origin` multi-domínio**
  - **Onde**: `apps/api/src/main.ts` (linha 40) e `apps/api/src/auth.ts` (linhas 26 e 45).
  - **Solução**: Substituir comparação estrita por `isAllowedOrigin(origin)` aceitando lista separada por vírgula em `WEB_ORIGIN` (e URLs de preview da Vercel quando `VERCEL_ENV === 'preview'`).

- [ ] **3.3 Alinhar rewrites entre Vercel e Next.js**
  - **Onde**: `vercel.json` (linhas 13–26) e `apps/web/next.config.ts` (linha 2).
  - **Solução**: Condicionar o `rewrites()` do `next.config.ts` para rodar apenas em desenvolvimento local (`process.env.VERCEL !== '1'` ou quando `API_URL` estiver explicitamente definida), evitando interceptação indesejada em produção.

---

## 6. Anel 4 — Experiência do Usuário (UX Specialist), Web & Mobile

### 6.1 Correção Crítica no Mobile (P0)
- [ ] **Desbloquear recebimento de pagamentos e corrigir `package.json`**
  - **Onde**: `apps/mobile/App.tsx` (linha 80), `apps/mobile/api.ts` (linha 16) e `apps/mobile/package.json` (linha 18).
  - **Solução**:
    1. Adicionar confirmação explícita no modal de pagamento do mobile para enviar `externalPaymentVerified: true` apenas quando confirmada.
    2. Formatar `result.fields` no `ApiError` de `apps/mobile/api.ts` para o usuário saber exatamente qual campo falhou.
    3. Remover a dependência circular `"gestao-capitular": "file:../.."` de `apps/mobile/package.json`.

### 6.2 Arquitetura de Informação & Jornadas Reais do Capítulo (UX)
- [ ] **Unificar a jornada "Dia de Reunião" (*Ritualística* + *Frequência*)**
  - **Onde**: `apps/web/app/ritual-calendar.tsx` (linhas 57–65) e `apps/web/app/page.tsx` (linhas 304–313).
  - **Problema de UX**: Hoje o Escrivão/Mestre Conselheiro precisa ir em *Ritualística* para ver o calendário e o resumo, e em *Frequência* para lançar chamada — duas telas para a mesma entidade (`Meeting`).
  - **Solução**: Adicionar o botão *Registrar/Ver presença* diretamente no card da reunião dentro de `RitualCalendar`, mantendo *Frequência* como visão consolidada de assiduidade por irmão e histórico de reuniões.

- [ ] **Prevenção de erros em ações irreversíveis (*Error Prevention*)**
  - **Onde**: `apps/web/app/page.tsx` (linhas 244–303).
  - **Solução**: Antes de executar ações de alto impacto (passagem de gestão, estorno de lançamento, cancelamento de cobrança/evento, encerramento de mandato), exibir confirmação clara resumindo o efeito da operação.

- [ ] **Relatórios úteis para prestação de contas e Auditoria legível**
  - **Onde**: `apps/web/app/page.tsx` (linha 314).
  - **Solução**:
    1. Em *Relatórios*: adicionar filtros por gestão, período e conta + exportação CSV (além do `window.print()`).
    2. Nova visão de *Auditoria* para `ADMIN` / `MASTER_COUNCILOR` / `ADVISOR` traduzindo ações técnicas (`ASSIGN`, `TRANSITION`, `CONFIRM`, `PASSWORD_RESET`) para português claro.

### 6.3 Arquitetura do Frontend Web
- [ ] **Modularizar `page.tsx`, tipar DTOs e sincronizar URL**
  - **Onde**: `apps/web/app/page.tsx` e `apps/web/app/components.tsx` (linha 5).
  - **Solução**:
    1. Quebrar `page.tsx` em componentes por domínio (`finance`, `members`, `chapter`, `meetings`, `settings`).
    2. Substituir `Row = Record<string, any>` por tipos explícitos alinhados aos retornos da API.
    3. Sincronizar a seção ativa com query string/App Router para suportar botão *Voltar* e *F5* sem voltar para *Início*.
    4. Remover o loop de fetch total em `apps/web/app/page.tsx` (linhas 116–121), usando paginação real na tabela de *Irmãos* e `GET /members/options` nos selects.

### 6.4 Estratégia Mobile (Uso de Campo)
- [ ] **Focar o app mobile no que acontece presencialmente no Capítulo**
  - **Onde**: `apps/mobile/App.tsx`.
  - **Solução**: Priorizar fluxo rápido de chamada de presença, conferência de pagamento em eventos/reuniões, registro de resumo ritualístico e consulta rápida de saldos/irmãos (deixando importação JSON e configurações avançadas exclusivas da Web).

---

## 7. Anel 5 — Qualidade, Testes, Portabilidade & CI/CD

- [ ] **7.1 Ampliar pirâmide de testes**
  - **Onde**: `apps/api/src/finance.test.ts`.
  - **Solução**: Adicionar testes unitários/contrato para passagem de gestão, cálculo de elegibilidade, idempotência com hash divergente, estorno parcial, cancelamento de cobrança, RBAC e validação Zod.

- [ ] **7.2 Portabilidade Linux/macOS/Windows dos scripts**
  - **Onde**: `scripts/provision-db.cjs` (linha 12), `scripts/create-admin.ps1` e `apps/api/scripts/integration.cjs` (linhas 33–34).
  - **Solução**: Resolver `psql`/`pg_dump` e Chrome/Chromium via `PATH` em Linux/macOS (mantendo fallback Windows) e criar `scripts/create-admin.cjs` multiplataforma.

- [ ] **7.3 Lint, Typecheck e GitHub Actions CI**
  - **Solução**: Adicionar `typecheck` na raiz, ESLint + Prettier e `.github/workflows/ci.yml` executando `db:generate`, `typecheck`, `test` e `build`.

---

## 8. Roteiro Sugerido de Execução (Amanhã)

| Bloco | Foco | Itens |
| :--- | :--- | :--- |
| **Bloco 1 (Desbloqueio P0)** | Build, Deploy e Bug Mobile | 6.1 (Mobile payment + `package.json`), 2.1 (`prisma.config.ts` + `database.ts`), 3.1–3.3 (Vercel `trust proxy`, CORS multi-origem, rewrites) |
| **Bloco 2 (Núcleo & Segurança P1)** | Domínio e Autenticação | 1.2 (`EventStatus.CLOSED`, `Charge.cancel`), 1.3 (RLS/sessões), 2.2 (troca/reset senha + `GET /audit`) |
| **Bloco 3 (Performance & UX P2)** | Escala e Jornada do Usuário | 1.1 (agregações SQL), 2.3 (paginação `/charges` + `/members/options`), 6.2–6.3 (Ritualística+Frequência, confirmações, modularização Web) |
| **Bloco 4 (Qualidade P3)** | Testes e Automação | 7.1 (testes), 7.2 (scripts multiplataforma), 7.3 (Lint + CI) |

### Comandos de Verificação Final
```bash
npm run db:generate
npm test
npm run build
npm run typecheck --prefix apps/mobile
```
