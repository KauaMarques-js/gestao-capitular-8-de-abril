const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
const url = new URL(process.env.DATABASE_URL);
if (url.username !== 'postgres' || url.pathname !== '/gestao_capitular') {
  throw new Error('Esperava a configuracao administrativa local inicial.');
}
if (fs.existsSync(path.join(root, '.env.admin'))) throw new Error('Configuracao inicial ja preservada. Revise antes de repetir.');
const bin = 'C:/Program Files/PostgreSQL/18/bin';
const args = ['-h',url.hostname,'-p',url.port,'-U',decodeURIComponent(url.username),'-d','gestao_capitular','-w'];
const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
function run(name, extra, input) {
  const r = spawnSync(path.join(bin, name+'.exe'), [...args,...extra], { input, env, encoding:'utf8' });
  if (r.status !== 0) throw new Error(name+' falhou (codigo '+r.status+'). Verifique localmente.');
  return r.stdout;
}
const existing = run('psql',['-X','-A','-t','-c',"SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"]).trim();
if (existing !== '0') throw new Error('Banco contem tabelas. Provisao inicial interrompida.');
const backup = path.join(root,'private-data','pre-initial.dump');
fs.mkdirSync(path.dirname(backup),{recursive:true});
run('pg_dump',['-Fc','-f',backup]);
const roles = run('psql',['-X','-A','-t','-c',"SELECT count(*) FROM pg_roles WHERE rolname IN ('capitular_app','capitular_migrator')"]).trim();
if (roles !== '0') throw new Error('Papeis ja existentes. Revise credenciais.');
const app = randomBytes(32).toString('hex');
const migrator = randomBytes(32).toString('hex');
fs.copyFileSync(envPath,path.join(root,'.env.admin'),fs.constants.COPYFILE_EXCL);
const makeUrl = (role,password) => {
  const u = new URL(url); u.username=role; u.password=password; u.hostname='127.0.0.1'; u.searchParams.set('schema','public'); return u.toString();
};
const next = 'DATABASE_URL="'+makeUrl('capitular_app',app)+'"\nMIGRATION_DATABASE_URL="'+makeUrl('capitular_migrator',migrator)+'"\nPORT=3001\nWEB_ORIGIN=http://localhost:3000\n';
fs.writeFileSync(path.join(root,'.env.pending'),next,{flag:'wx'});
run('psql',['-X','-v','ON_ERROR_STOP=1','-1','-f','-'],`
CREATE ROLE capitular_app LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB PASSWORD '${app}';
CREATE ROLE capitular_migrator LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB PASSWORD '${migrator}';
ALTER DATABASE gestao_capitular OWNER TO capitular_migrator;
REVOKE CONNECT ON DATABASE gestao_capitular FROM PUBLIC;
GRANT CONNECT ON DATABASE gestao_capitular TO capitular_migrator,capitular_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO capitular_migrator;
GRANT USAGE ON SCHEMA public TO capitular_app;
ALTER DEFAULT PRIVILEGES FOR ROLE capitular_migrator IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO capitular_app;
ALTER DEFAULT PRIVILEGES FOR ROLE capitular_migrator IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO capitular_app;
`);
fs.renameSync(path.join(root,'.env.pending'),envPath);
console.log('Backup criado; papeis separados e ambiente configurado.');
