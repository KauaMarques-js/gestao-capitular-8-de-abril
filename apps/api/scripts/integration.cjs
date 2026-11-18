const { spawnSync, spawn } = require('node:child_process');
const { resolve } = require('node:path');
const { readFileSync } = require('node:fs');
const { randomBytes,randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { parse } = require('dotenv');
const { hash } = require('argon2');
const root = resolve(__dirname,'../../..');
const settings = parse(readFileSync(resolve(root,'.env')));
const adminSettings = parse(readFileSync(resolve(root,'.env.admin')));
const dbName = 'gestao_capitular_test_'+Date.now();
const urlFor=(value,name)=>{const u=new URL(value);u.pathname='/'+name;u.searchParams.delete('schema');return u.toString()};
const admin = new Client({connectionString:urlFor(adminSettings.DATABASE_URL,'postgres')});
const env={...process.env,DATABASE_URL:urlFor(settings.DATABASE_URL,dbName),MIGRATION_DATABASE_URL:urlFor(settings.MIGRATION_DATABASE_URL,dbName),PORT:'3199',API_HOST:'127.0.0.1',NODE_ENV:'test',WEB_ORIGIN:'http://127.0.0.1:3200'};
let server,created=false;
const base='http://127.0.0.1:3199/api/v1';
let token='';
const call=async(method,path,body,status=method==='POST'?201:200)=>{
  const res=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal(res.headers.get('cache-control'),'no-store','Respostas da API privada não devem ser armazenadas em cache.');
  const out=await res.json();
  assert.equal(res.status,status,method+' '+path+' status '+res.status+' '+(out.message??''));
  return out;
};
const login=async(email,password)=>{token='';const result=await call('POST','/auth/login',{email,password,client:'mobile'});token=result.token;};

async function webSmoke(password) {
  const { chromium } = require('playwright-core');
  const { existsSync } = require('node:fs');
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ].find(path => path && existsSync(path));
  assert.ok(executablePath, 'Chrome ou Edge necessário para o teste web.');
  const web = spawn(process.execPath,[resolve(root,'node_modules/next/dist/bin/next'),'dev','-p','3200','-H','127.0.0.1'],{
    cwd:resolve(root,'apps/web'),env:{...process.env,API_URL:'http://127.0.0.1:3199',NEXT_TELEMETRY_DISABLED:'1'},stdio:'inherit'
  });
  let browser;
  try{
    let ready=false;
    for(let i=0;i<120;i++){
      if(web.exitCode!==null)throw new Error('Servidor web encerrou com código '+web.exitCode);
      try{if((await fetch('http://127.0.0.1:3200/')).ok){ready=true;break;}}catch{}
      await new Promise(r=>setTimeout(r,500));
    }
    assert.ok(ready,'Servidor web não ficou disponível.');
    browser=await chromium.launch({executablePath,headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await page.goto('http://127.0.0.1:3200/',{waitUntil:'networkidle'});
    await page.getByLabel('E-mail',{exact:true}).fill('treasurer@example.invalid');
    await page.getByLabel('Senha',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    await page.getByRole('heading',{name:'Início',exact:true}).waitFor();
    await page.getByText(/940,00/).first().waitFor();
    await page.getByRole('button',{name:'Menu',exact:true}).click();
    await page.getByRole('button',{name:'Cobranças',exact:true}).click();
    await page.getByRole('button',{name:'Conferir pagamento',exact:true}).click();
    await page.getByLabel('Gestão',{exact:true}).selectOption({label:'Teste'});
    await page.getByLabel('Referência ou observação',{exact:true}).fill('Pagamento externo conferido');
    await page.getByLabel('Conta',{exact:true}).selectOption({label:'Caixa teste'});
    await page.getByLabel('Categoria',{exact:true}).selectOption({label:'Mensalidade'});
    const verification=page.getByRole('checkbox',{name:'Confirmo que este pagamento foi realizado fora do site e conferido.'});
    assert.equal(await verification.isChecked(),false);
    await page.getByRole('button',{name:'Salvar',exact:true}).click();
    assert.equal(await verification.evaluate(el=>el.validity.valueMissing),true);
    await verification.check();
    await page.getByRole('button',{name:'Salvar',exact:true}).click();
    await page.getByText('Registro salvo.',{exact:true}).waitFor();
    await page.getByRole('cell',{name:'Paga',exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Layout móvel excede a largura da tela.');
    await page.getByRole('button',{name:'Menu',exact:true}).click();
    await page.getByRole('button',{name:'Início',exact:true}).click();
    await page.getByText(/970,00/).first().waitFor();
    await page.getByRole('button',{name:'Sair',exact:true}).click();
    await page.getByRole('button',{name:'Entrar',exact:true}).waitFor();
    await page.setViewportSize({width:1366,height:900});
    await page.getByLabel('E-mail',{exact:true}).fill('admin@example.invalid');
    await page.getByLabel('Senha',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    await page.getByRole('heading',{name:'Configurações',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Caixa',exact:true}).count(),0);
    await page.getByRole('heading',{name:'Usuários e permissões',exact:true}).waitFor();
    console.log('Navegador: login, layout móvel, conferência de pagamento externo, saldo, logout e perfil administrativo aprovados.');
  }finally{
    if(browser)await browser.close();
    if(web.pid&&web.exitCode===null){
      if(process.platform==='win32')spawnSync('taskkill',['/PID',String(web.pid),'/T','/F'],{stdio:'ignore'});
      else web.kill();
    }
  }
}

const run=async()=>{
 await admin.connect();
 try {
  await admin.query('CREATE DATABASE '+dbName+' OWNER capitular_migrator');
  created=true;
  await admin.query('REVOKE CONNECT ON DATABASE '+dbName+' FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE '+dbName+' TO capitular_app');
  const owner=new Client({connectionString:env.MIGRATION_DATABASE_URL});
  await owner.connect();
  try{
    await owner.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO capitular_app; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO capitular_app; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO capitular_app;');
    const migrated=spawnSync(process.execPath,[resolve(root,'node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:resolve(root,'apps/api'),env,encoding:'utf8'});
    assert.equal(migrated.status,0,'Migration de teste falhou: '+migrated.stderr);
    const password=randomBytes(20).toString('hex');
    const passwordHash=await hash(password);
    const chapterId=randomUUID(), adminId=randomUUID(), otherId=randomUUID();
    await owner.query('INSERT INTO "Chapter" ("id","name","number","city") VALUES ($1,$2,$3,$4),($5,$6,$7,$8)',[chapterId,'Teste isolado',999999,'Teste',otherId,'Outro teste',999998,'Teste']);
    await owner.query('INSERT INTO "User" ("id","chapterId","email","passwordHash","profiles") VALUES ($1,$2,$3,$4,ARRAY[\'ADMIN\']::"Profile"[])',[adminId,chapterId,'admin@example.invalid',passwordHash]);
    const foreignMember=randomUUID();
    await owner.query('INSERT INTO "Member" ("id","chapterId","name","updatedAt") VALUES ($1,$2,$3,NOW())',[foreignMember,otherId,'Isolado']);
    server=spawn(process.execPath,['dist/main.js'],{cwd:resolve(root,'apps/api'),env,stdio:'inherit'});
    for(let i=0;i<50;i++){try{const response=await fetch(base+'/auth/me');if(response.status===401)break;}catch{} await new Promise(r=>setTimeout(r,200));}
    await call('GET','/auth/me',undefined,401);
    await call('GET','/users',undefined,401);
    await login('admin@example.invalid',password);
    await call('GET','/dashboard',undefined,403);
    const master=await call('POST','/users',{email:'master@example.invalid',password,profiles:['MASTER_COUNCILOR']});
    await call('POST','/users',{email:'treasurer@example.invalid',password,profiles:['TREASURER']});
    await login('master@example.invalid',password);
    const masterToken=token;
    await call('GET','/users',undefined,403);
    await call('POST','/users/access',{id:master.id,active:true,profiles:['MASTER_COUNCILOR']},403);
    await call('GET','/members/'+foreignMember,undefined,422);
    const term=await call('POST','/terms',{ordinal:'Teste',startsAt:'2026-01-01',endsAt:'2026-12-31'});
    const input={membros:[{nome_completo:'Membro sintético',identidade_demolay:'0001'},{nome_completo:'Membro sintético',identidade_demolay:'0001'}]};
    const preview=await call('POST','/imports/members/preview',input);
    assert.equal(preview.unique,1);assert.equal(preview.duplicates,1);
    await call('POST','/imports/members/commit',{fingerprint:preview.fingerprint,data:input});
    const members=await call('GET','/members');assert.equal(members.total,1);
    assert.equal(members.items[0].identity,'0001');
    const memberId=members.items[0].id;
    const role=await call('POST','/roles',{name:'Teste',exclusive:true});
    await call('POST','/role-assignments',{memberId,roleId:role.id,termId:term.id,startsAt:'2026-01-01',endsAt:'2026-12-31'});
    await call('POST','/role-assignments',{memberId,roleId:role.id,termId:term.id,startsAt:'2026-02-01',endsAt:'2026-03-01'},409);
    const meeting=await call('POST','/meetings',{termId:term.id,date:'2026-11-01',category:'Teste'});
    await call('PUT','/meetings/'+meeting.id+'/attendance',[{memberId,status:'PRESENT'}]);
    assert.equal((await call('GET','/members/'+memberId+'/frequency')).percent,100);
    const event=await call('POST','/events',{termId:term.id,name:'Evento teste',startsAt:'2026-11-01'});
    await call('POST','/accounts',{name:'Sem acesso',kind:'CASH',available:true},403);
    await login('treasurer@example.invalid',password);
    await call('POST','/members',{name:'Sem acesso'},403);
    const account=await call('POST','/accounts',{name:'Caixa teste',kind:'CASH',available:true,opening:{effectiveDate:'2026-01-01',amount:'1000.00',evidence:'Teste'}});
    const reserve=await call('POST','/accounts',{name:'Reserva teste',kind:'RESERVE',available:false});
    const income=await call('POST','/categories',{name:'Mensalidade',direction:'INCOME'});
    const expense=await call('POST','/categories',{name:'Despesa',direction:'EXPENSE'});
    const batch={termId:term.id,competence:'2026-11-01',dueDate:'2026-11-10',amount:'50.00'};
    assert.equal((await call('POST','/charges/batch/preview',batch)).newCharges,0);
    await call('POST','/members/'+memberId+'/eligibility',{status:'YES',effectiveFrom:'2026-11-01',reason:'Teste'});
    const p=await call('POST','/charges/batch/preview',batch);
    assert.equal(p.newCharges,1);
    await call('POST','/charges/batch/commit',{data:batch,fingerprint:p.fingerprint});
    assert.equal((await call('POST','/charges/batch/preview',batch)).newCharges,0);
    const charge=(await call('GET','/charges'))[0];
    const pay={externalPaymentVerified:true,termId:term.id,effectiveDate:'2026-11-02',description:'Teste',categoryId:income.id,accountId:account.id,amount:'20.00',allocations:[{chargeId:charge.id,amount:'20.00'}],idempotencyKey:randomUUID()};
    await call('POST','/payments',{...pay,externalPaymentVerified:false},422);
    await call('POST','/payments',{...pay,externalPaymentVerified:undefined},422);
    assert.equal((await call('GET','/charges'))[0].balance,'50.00');
    const one=await call('POST','/payments',pay);
    assert.equal((await call('POST','/payments',pay)).id,one.id);
    await call('POST','/payments',{...pay,description:'Outro'},409);
    assert.equal((await call('GET','/charges'))[0].balance,'30.00');
    const two=await call('POST','/payments',{...pay,amount:'30.00',allocations:[{chargeId:charge.id,amount:'30.00'}],idempotencyKey:randomUUID()});
    assert.equal((await call('GET','/charges'))[0].status,'PAID');
    await call('POST','/transactions/'+two.id+'/reverse',{termId:term.id,effectiveDate:'2026-11-03',reason:'Teste',idempotencyKey:randomUUID()});
    assert.equal((await call('GET','/charges'))[0].balance,'30.00');
    await call('POST','/transactions',{termId:term.id,effectiveDate:'2026-11-04',description:'Transferência',direction:'TRANSFER',accountId:account.id,destinationId:reserve.id,amount:'200.00',idempotencyKey:randomUUID()});
    await call('POST','/transactions',{termId:term.id,effectiveDate:'2026-11-04',description:'Despesa',direction:'EXPENSE',accountId:account.id,categoryId:expense.id,eventId:event.id,amount:'80.00',idempotencyKey:randomUUID()});
    const eventSummary=await call('GET','/events/'+event.id+'/summary');
    assert.equal(eventSummary.result,'-80.00');assert.equal(eventSummary.margin,null);
    assert.equal((await call('GET','/dashboard')).balance,'940.00');
    const userToken=token;
    await call('PUT','/meetings/'+meeting.id+'/summary',{summary:'Resumo de teste'},403);
    if(!process.argv.includes('--web')){
      await login('master@example.invalid',password);
      await call('PUT','/meetings/'+meeting.id+'/summary',{summary:'Resumo de teste'});
      await call('POST','/terms/'+term.id+'/transition',{ordinal:'Próxima',startsAt:'2026-11-01'},409);
      const next=await call('POST','/terms/'+term.id+'/transition',{ordinal:'Próxima',startsAt:'2026-11-10'});
      const terms=await call('GET','/terms');
      assert.equal(terms.find(r=>r.id===term.id).closed,true);
      assert.equal(terms.find(r=>r.id===term.id).endsAt.slice(0,10),'2026-11-09');
      assert.equal(terms.find(r=>r.id===next.id).closed,false);
      const assignments=await call('GET','/role-assignments');
      assert.equal(assignments.find(r=>r.term.id===term.id).endsAt.slice(0,10),'2026-11-09');
      const history=await call('GET','/meetings');
      assert.equal(history.find(r=>r.id===meeting.id).summary,'Resumo de teste');
      await call('PUT','/meetings/'+meeting.id+'/summary',{summary:'Alteração após encerramento'},409);
      console.log('Passagem de gestão, histórico e resumo ritualístico aprovados.');
    }
    await login('admin@example.invalid',password);
    await call('POST','/users/access',{id:adminId,active:false,profiles:['ADMIN']},409);
    await call('POST','/users/access',{id:master.id,active:false,profiles:['MASTER_COUNCILOR']});
    token=masterToken;
    await call('GET','/auth/me',undefined,401);
    const unscoped=new Client({connectionString:env.DATABASE_URL});
    await unscoped.connect();
    try{assert.equal((await unscoped.query('SELECT count(*)::int AS n FROM "Member"')).rows[0].n,0);}finally{await unscoped.end();}
    token=userToken;
    if(process.argv.includes('--web'))await webSmoke(password);
    console.log('Integração: autenticação, RBAC, RLS, importação, cargos, frequência, caixa, cobranças, idempotência, estorno e evento aprovados.');
  }finally{await owner.end();}
 }finally{
  if(server){server.kill();await new Promise(r=>setTimeout(r,300));}
  if(created)await admin.query('DROP DATABASE '+dbName+' WITH (FORCE)');
  await admin.end();
 }
};
run().catch(e=>{console.error(e);process.exitCode=1;});
