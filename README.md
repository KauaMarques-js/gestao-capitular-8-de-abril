<img src="assets/brasao-capitulo-8-de-abril.png" width="88" alt="Brasão original do Capítulo 8 de Abril nº 954">

# Gestão Capitular | 8 de Abril

Sistema privado de secretaria e tesouraria do Capítulo 8 de Abril nº 954, em Cuiabá.

- Quadro de irmãos, frequência e calendário ritualístico com registro das reuniões.
- Diretoria, mandatos e passagem de gestão com histórico.
- Caixa, mensalidades, recebimentos, estornos e prestação de contas.
- Acesso por perfil e auditoria das operações.

**Stack.** Next.js, React e TypeScript na web, Expo e React Native no mobile, NestJS, Prisma e PostgreSQL na API.

## Instalação

Use Node.js 24 LTS, npm e PostgreSQL. Clone o repositório e entre na pasta do projeto.

```powershell
npm ci
Copy-Item .env.example .env
```

Crie a base e os dois papéis abaixo como administrador do PostgreSQL. Troque as senhas ilustrativas por senhas locais distintas e preencha as duas URLs no `.env`. Codifique caracteres reservados nas senhas ao incluí-las nas URLs.

<details>
<summary>Comandos de provisionamento do PostgreSQL</summary>

Na base `postgres`, execute fora de uma transação:

```sql
CREATE ROLE capitular_migrator LOGIN PASSWORD 'SENHA_EXEMPLO_MIGRATOR';
CREATE ROLE capitular_app LOGIN PASSWORD 'SENHA_EXEMPLO_APP';
CREATE DATABASE gestao_capitular OWNER capitular_migrator;
REVOKE CONNECT ON DATABASE gestao_capitular FROM PUBLIC;
GRANT CONNECT ON DATABASE gestao_capitular TO capitular_migrator, capitular_app;
```

Reconecte à base `gestao_capitular` como administrador:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO capitular_migrator;
GRANT USAGE ON SCHEMA public TO capitular_app;
ALTER DEFAULT PRIVILEGES FOR ROLE capitular_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO capitular_app;
ALTER DEFAULT PRIVILEGES FOR ROLE capitular_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO capitular_app;
```

</details>

```powershell
npm run db:generate
npm run db:deploy
.\scripts\create-admin.ps1
```

Abra dois terminais na raiz e execute `npm run dev` em um e `npm run dev:web` no outro. Acesse [localhost:3000](http://localhost:3000). A API escuta na porta 3001 por padrão. O administrador inicial é criado pelo script com senha digitada localmente.

O app móvel tem dependências próprias. Em `apps/mobile`, execute `npm ci` e `npm start`. Para um dispositivo físico, configure `EXPO_PUBLIC_API_URL` com o endereço acessível da API, incluindo `/api/v1`, e ajuste `API_HOST` para a interface local apropriada. O app exige HTTPS em produção.

Na raiz, `npm test` executa os testes e `npm run build` compila a API e a web.

## Estrutura

```text
apps/api/      API, schema e migrações
apps/web/      Interface web
apps/mobile/   Aplicativo Expo
assets/        Identidade institucional
scripts/       Configuração do ambiente local
```

**Autor:** Kauã Marques Almeida

Software privado, destinado ao uso interno do Capítulo 8 de Abril. Cadastros, comprovantes, dados financeiros e credenciais devem permanecer fora do repositório.
