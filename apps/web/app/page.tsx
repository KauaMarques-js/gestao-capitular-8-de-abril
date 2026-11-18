'use client';
import { useState, useEffect, useCallback, useRef, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type Actor, label, date, money, now } from './api-client';
import { DataForm, Table, field, select, choices, options, col, type Row, type Field, type FormValues } from './components';
import { RitualCalendar } from './ritual-calendar';

const manager=['MASTER_COUNCILOR','SECRETARY'];
const financial=['TREASURER','MASTER_COUNCILOR','ADVISOR'];
const readers=[...new Set([...manager,...financial])];
const operationalProfiles=['TREASURER','MASTER_COUNCILOR','SECRETARY'];
const profiles=['ADMIN',...operationalProfiles];
const chapterRoles=[...operationalProfiles.map(label),'1º Conselheiro','2º Conselheiro'];
const operationalRoles=chapterRoles.map(name=>({value:name,label:name}));
const accessProfiles=(existing:string[])=>[...new Set([...profiles,...existing])];
type Page='Início'|'Caixa'|'Irmãos'|'Diretoria'|'Cobranças'|'Eventos'|'Frequência'|'Ritualística'|'Relatórios'|'Configurações';
const movementTypes=['INCOME','EXPENSE','TRANSFER'] as const;
type MovementType=(typeof movementTypes)[number];
type Editor={title:string;fields:Field[];run:(v:FormValues)=>Promise<void>;key:string;movement?:MovementType};
type Preview={title:string;summary:Row;commit:()=>Promise<void>};
const menu: {title:Page;roles:string[]}[]=[
  {title:'Início',roles:financial},{title:'Caixa',roles:financial},{title:'Irmãos',roles:readers},
  {title:'Diretoria',roles:readers},{title:'Cobranças',roles:[...financial,'MEMBER']},
  {title:'Eventos',roles:readers},{title:'Frequência',roles:readers},{title:'Ritualística',roles:readers},{title:'Relatórios',roles:financial},
  {title:'Configurações',roles:['ADMIN','TREASURER']}
];
const has=(actor:Actor,...roles:string[])=>roles.some(r=>actor.profiles.includes(r));
const list=(data:Row|Row[]|undefined):Row[]=>Array.isArray(data)?data:Array.isArray(data?.items)?data.items:[];
const formatProfiles=(values:string[])=>values.map(label).join(', ');
const dateField=(key:string,title:string,optional=false,initial?:string)=>field(key,title,'date',optional,initial);
const description=field('description','Descrição');
const amount=field('amount','Valor (R$)','money');
const reason=field('reason','Motivo');
const effective=dateField('effectiveDate','Data efetiva',false,now());
const memberCols=[col('Nome','name'),col('Identidade','identity'),col('Situação','administrativeStatus'),col('Atividade','activity',label)];
const inactiveMember=(member:Row)=>member.activity==='INACTIVE'||member.activity==='AWAY'||
  (member.activity==='UNKNOWN'&&['Inativo','Afastado'].includes(member.administrativeStatus));
const chargeCols=[{title:'Irmão',render:(r:Row)=>r.member?.name??'—'},col('Tipo','kind'),col('Competência','competence',date),col('Vencimento','dueDate',date),col('Devido','due',money),col('Pago','paid',money),col('Em aberto','balance',money),col('Estado','status',label)];

export default function Home() {
  const [actor,setActor]=useState<Actor|null>(null),[initial,setInitial]=useState(true),[loginError,setLoginError]=useState(''),[logging,setLogging]=useState(false);
  const exit=useCallback(()=>setActor(null),[]);
  useEffect(()=>{api<Actor>('/auth/me').then(setActor).catch(e=>{if(!(e instanceof ApiError&&e.status===401))setLoginError('Não foi possível conectar ao servidor.');}).finally(()=>setInitial(false));},[]);
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(logging)return;
    setLogging(true);setLoginError('');
    const data=new FormData(event.currentTarget);
    try{await api('/auth/login','POST',{email:data.get('email'),password:data.get('password'),client:'web'});setActor(await api<Actor>('/auth/me'));}
    catch(e){setLoginError(e instanceof Error?e.message:'Falha de autenticação.');}finally{setLogging(false);}
  }
  if(!actor)return <main className="login-page">
    <div className="login-frame" aria-hidden="true">
      <span>⚜︎</span><span>⚜︎</span><span>⚜︎</span><span>⚜︎</span>
    </div>
    <div className="login-card">
      <section className="login-identity" aria-labelledby="login-title">
        <img className="login-emblem" src="/brand/cabecalho-capitulo-8-de-abril.jpg" width={1287} height={389}
          alt="Capítulo 8 de Abril nº 954, Ordem DeMolay"/>
        <div className="login-ornament" aria-hidden="true">
          <img className="login-demolay-mark" src="/brand/emblema-demolay.webp" width={200} height={200} alt=""/>
        </div>
        <h1 id="login-title">Gestão<br/>Capitular</h1>
        <div className="login-ornament login-ornament-end" aria-hidden="true"><span>◆</span></div>
      </section>
      <section className="login-access" aria-labelledby="access-title">
        <div className="login-ornament" aria-hidden="true"><span>⚜︎</span></div>
        <h2 id="access-title">Acesso à gestão</h2>
        {initial?<p role="status">Verificando sessão…</p>:<form onSubmit={login} onInput={()=>{if(loginError)setLoginError('');}}>
          {loginError&&<div role="alert" className="notice error">{loginError}</div>}
          <label><span>E-mail</span><input name="email" type="email" autoComplete="username" readOnly={logging} required/></label>
          <label><span>Senha</span><input name="password" type="password" autoComplete="current-password" readOnly={logging} required/></label>
          <span className="sr-only" role="status">{logging?'Entrando…':''}</span>
          <button type="submit" disabled={logging} className="primary">{logging?'Entrando…':'Entrar'}</button>
        </form>}
      </section>
    </div>
  </main>;
  return <Workspace actor={actor} onExit={exit}/>;
}

function Workspace({actor,onExit}:{actor:Actor;onExit:()=>void}){
  const allowed=menu.filter(m=>has(actor,...m.roles));
  const [page,setPage]=useState<Page>(allowed[0]?.title??'Configurações');
  const activePage=useRef(page);
  const [menuOpen,setMenuOpen]=useState(false);
  const [loadError,setLoadError]=useState('');
  const request=useRef(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const [data,setData]=useState<Record<string,Row|Row[]>>({}),[busy,setBusy]=useState(true),[failure,setFailure]=useState(''),[notice,setNotice]=useState('');
  const [editor,setEditor]=useState<Editor|null>(null),[preview,setPreview]=useState<Preview|null>(null),[confirming,setConfirming]=useState(false);
  const [blockedMovement,setBlockedMovement]=useState<MovementType|null>(null);
  const [historyTerm,setHistoryTerm]=useState('');
  const [ritualDay,setRitualDay]=useState(now);
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[index,setIndex]=useState(1),[detail,setDetail]=useState<Row|null>(null),[attendance,setAttendance]=useState<Row|null>(null),[attendanceBusy,setAttendanceBusy]=useState(false);
  const canManage=has(actor,...manager),treasurer=has(actor,'TREASURER'),master=has(actor,'MASTER_COUNCILOR'),admin=has(actor,'ADMIN'),finance=has(actor,...financial);
  const load=useCallback(async()=>{
    if(activePage.current!==page)return;
    const id=++request.current;
    setBusy(true);setLoadError('');
    try{
      const paths:Record<string,string>={};
      if(has(actor,...readers))Object.assign(paths,{terms:'/terms'});
      if(page==='Início'||page==='Relatórios')paths.dashboard='/dashboard';
      if(page==='Caixa'||page==='Relatórios')Object.assign(paths,{accounts:'/accounts',transactions:'/transactions?page='+index,categories:'/categories',events:'/events'});
      if(page==='Irmãos')paths.members='/members?q='+encodeURIComponent(query);
      if(page==='Diretoria')Object.assign(paths,{roles:'/roles',assignments:'/role-assignments'});
      if(page==='Cobranças'){paths.charges='/charges';if(finance)Object.assign(paths,{accounts:'/accounts',categories:'/categories',events:'/events'});}
      if(page==='Eventos')paths.events='/events';
      if(page==='Frequência'||page==='Ritualística')paths.meetings='/meetings';
      if(page==='Configurações'){if(admin)paths.users='/users';if(treasurer)Object.assign(paths,{accounts:'/accounts',categories:'/categories'});}
      if((canManage&&['Diretoria','Frequência'].includes(page))||(treasurer&&page==='Cobranças')||(admin&&page==='Configurações')){
        paths.memberOptions='/members?q=';
      }
      const results=await Promise.all(Object.entries(paths).map(async ([key,path])=>[key,await api(path)] as const));
      const next=Object.fromEntries(results);
      for(const key of ['members','memberOptions']){
        if(!next[key]||id!==request.current)continue;
        const first=next[key] as Row;
        const more=await Promise.all(Array.from({length:Math.max(0,Math.ceil(first.total/50)-1)},(_,i)=>api<Row>(paths[key]+'&page='+(i+2))));
        next[key]=[...first.items,...more.flatMap(r=>r.items)];
      }
      if(id===request.current)setData(next);
    }catch(e){
      if(id!==request.current)return;
      if(e instanceof ApiError&&e.status===401){onExit();return;}
      setLoadError('Não foi possível carregar esta tela.');
    }finally{if(id===request.current)setBusy(false);}
  },[actor,page,index,query,canManage,treasurer,admin,finance,onExit]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{heading.current?.focus();},[page]);
  const rows=(key:string)=>list(data[key]);
  const term=select('termId','Gestão',options(rows('terms'),'ordinal'));
  const openTerms=rows('terms').filter(r=>!r.closed);
  const currentTerm=openTerms.find(r=>r.startsAt.slice(0,10)<=now()&&(!r.endsAt||r.endsAt.slice(0,10)>=now()));
  const activeAccounts=rows('accounts').filter(r=>r.active);
  const person=select('memberId','Irmão',options(rows('memberOptions')));
  const account=select('accountId','Conta',options(rows('accounts')));
  const event=select('eventId','Evento',options(rows('events')),true);
  const category=(direction:string)=>select('categoryId','Categoria',options(rows('categories').filter(r=>r.direction===direction&&r.active)));
  const saved=async(message='Registro salvo.')=>{
    if(activePage.current!==page)return;
    setEditor(null);setPreview(null);setDetail(null);setNotice(message);await load();
  };
  function open(title:string,fields:Field[],path:string,transform:(v:FormValues)=>unknown=v=>v,method='POST',movement?:MovementType){
    setNotice('');setEditor({title,fields,movement,key:crypto.randomUUID(),run:async v=>{await api(path,method,transform(v));await done();}});
  }
  const done=()=>saved();
  function changePage(next:Page){
    if(next!==page){request.current++;setBusy(true);setLoadError('');}
    activePage.current=next;
    setMenuOpen(false);setPage(next);setIndex(1);setQuery('');setSearch('');setEditor(null);
    setBlockedMovement(null);setPreview(null);setDetail(null);setAttendance(null);setNotice('');setFailure('');
  }
  async function logout(){try{await api('/auth/logout','POST');onExit();}catch(e){setFailure(e instanceof Error?e.message:'Falha ao sair.');}}
  async function showMember(id:string){
    setFailure('');
    try{
      const [item,frequency,charges]=await Promise.all([
        api<Row>('/members/'+id),
        api<Row>('/members/'+id+'/frequency'),
        treasurer?api<Row[]>('/charges?memberId='+encodeURIComponent(id)):Promise.resolve(undefined)
      ]);
      setDetail({...item,frequency,charges});
    }catch(e){setFailure(e instanceof Error?e.message:'Falha ao consultar.');}
  }
  async function showAttendance(id:string){setFailure('');try{setAttendance(await api('/meetings/'+id+'/attendance'));}catch(e){setFailure(e instanceof Error?e.message:'Falha ao consultar.');}}
  function memberForm(r?:Row){open(r?'Editar cadastro':'Cadastrar irmão',[field('name','Nome completo','text',false,r?.name),field('identity','Identidade DeMolay','text',true,r?.identity??''),field('uf','UF','text',true,r?.uf??''),field('organization','Organização','text',true,r?.organization??''),dateField('joinedAt','Ingresso',true,r?.joinedAt?.slice(0,10)),dateField('leftAt','Saída',true,r?.leftAt?.slice(0,10))],r?'/members/'+r.id:'/members',v=>r?{...v,identity:v.identity??null,uf:v.uf??null,organization:v.organization??null,joinedAt:v.joinedAt??null,leftAt:v.leftAt??null}:v,r?'PATCH':'POST');}
  function status(r:Row,dimension:string){open(dimension==='activity'?'Alterar atividade':'Alterar situação administrativa',[dimension==='activity'?select('value','Atividade',choices(['ACTIVE','INACTIVE','AWAY','UNKNOWN'])):field('value','Situação administrativa'),dateField('effectiveFrom','Vigência',false,now()),reason],'/members/'+r.id+'/status',v=>({...v,dimension}));}
  function eligibility(r:Row){open('Elegibilidade de cobrança — '+r.name,[select('status','Elegível',choices(['YES','NO','REVIEW'])),dateField('effectiveFrom','Início',false,now()),dateField('effectiveTo','Fim',true),reason],'/members/'+r.id+'/eligibility');}
  function movementPrerequisites(direction:MovementType){
    const missing:string[]=[];
    if(!openTerms.length)missing.push('uma gestão aberta');
    if(activeAccounts.length<(direction==='TRANSFER'?2:1)){
      missing.push(direction==='TRANSFER'?'duas contas ativas':'uma conta ativa');
    }
    if(direction!=='TRANSFER'&&!category(direction).options?.length){
      missing.push('uma categoria ativa de '+label(direction).toLowerCase());
    }
    return missing;
  }
  function movement(direction:MovementType){
    if(editor?.movement===direction)return;
    if(movementPrerequisites(direction).length){
      setEditor(null);
      setBlockedMovement(direction);
      return;
    }
    setBlockedMovement(null);
    const key=crypto.randomUUID();
    const accounts=options(activeAccounts);
    const management=select('termId','Gestão',options(openTerms,'ordinal'));
    const origin=select('accountId',direction==='TRANSFER'?'Conta de origem':'Conta',accounts);
    const extra=direction==='TRANSFER'
      ?[select('destinationId','Conta de destino',accounts)]
      :[category(direction),select('eventId','Evento',options(rows('events').filter(r=>!['CLOSED','CANCELLED'].includes(r.status))),true)];
    open(label(direction),[management,dateField('effectiveDate','Data efetiva',false,now()),description,origin,...extra,amount],
      '/transactions',v=>{
        if(direction==='TRANSFER'&&v.accountId===v.destinationId)throw new Error('Selecione contas diferentes.');
        return {...v,direction,idempotencyKey:key};
      },'POST',direction);
  }
  function payment(r:Row){
    const key=crypto.randomUUID();
    open('Conferir pagamento — '+(r.member?.name??''),[term,dateField('effectiveDate','Data do pagamento',false,now()),field('description','Referência ou observação'),account,category('INCOME'),field('amount','Valor recebido (R$)','money',false,r.balance),{...field('externalPaymentVerified','Confirmo que este pagamento foi realizado fora do site e conferido.','checkbox'),requiredChecked:true}],'/payments',v=>({...v,...(r.eventId?{eventId:r.eventId}:{}),allocations:[{chargeId:r.id,amount:v.amount}],idempotencyKey:key}));
  }
  function batch(){setEditor({title:'Gerar mensalidades',key:crypto.randomUUID(),fields:[term,dateField('competence','Competência (primeiro dia do mês)',false,now().slice(0,7)+'-01'),dateField('dueDate','Vencimento'),amount],run:async v=>{const result=await api<Row>('/charges/batch/preview','POST',v);setEditor(null);setPreview({title:'Confirmar geração de mensalidades',summary:result,commit:async()=>{await api('/charges/batch/commit','POST',{data:v,fingerprint:result.fingerprint});await saved('Mensalidades registradas.');}});}});}
  async function importFile(file:File|undefined){if(!file)return;setFailure('');try{if(file.size>1000000)throw new Error('Arquivo acima de 1 MB.');const raw=JSON.parse(await file.text());const input=Array.isArray(raw)?{membros:raw}:raw;const result=await api<Row>('/imports/members/preview','POST',input);setPreview({title:'Confirmar importação privada',summary:result,commit:async()=>{await api('/imports/members/commit','POST',{data:input,fingerprint:result.fingerprint});await saved('Importação concluída.');}});}catch(e){setFailure(e instanceof Error?e.message:'Arquivo inválido.');}}
  async function confirmPreview(){if(!preview)return;setConfirming(true);setFailure('');try{await preview.commit();}catch(e){setFailure(e instanceof Error?e.message:'Falha na confirmação.');}finally{setConfirming(false);}}
  function paginate(key:string){const record=data[key] as Row|undefined;if(!record||!record.total)return null;return <div className="toolbar"><button disabled={index===1} onClick={()=>setIndex(i=>i-1)}>Anterior</button><span>Página {index} de {Math.ceil(record.total/50)}</span><button disabled={index>=Math.ceil(record.total/50)} onClick={()=>setIndex(i=>i+1)}>Próxima</button></div>;}
  const action=(name:string,handler:()=>void)=> <button onClick={handler}>{name}</button>;
  const transCols=[col('Data','effectiveDate',date),col('Descrição','description'),col('Tipo','direction',label),{title:'Categoria',render:(r:Row)=>r.category?.name??'—'},{title:'Conta / valor',render:(r:Row)=>r.entries?.map((e:Row)=>(e.account?.name??'')+' '+money(e.amount)).join(' / ')}];
  const accountCols=[col('Nome','name'),col('Tipo','kind',label),col('Disponível','available',v=>v?'Sim':'Não'),col('Saldo','balance',money)];
  const dashboard=data.dashboard as Row|undefined;
  let content:ReactNode=null;
  if(page==='Início')content=dashboard&&<><div className="grid">{[['Saldo total',dashboard.balance],['Disponível',dashboard.available],['A receber',dashboard.receivable]].map(([name,value])=><div className="metric" key={name}><span>{name}</span><strong>{money(value)}</strong></div>)}</div>{treasurer&&<div className="toolbar">{action('Novo lançamento',()=>changePage('Caixa'))}{action('Conferir pagamentos',()=>changePage('Cobranças'))}</div>}<Table title="Contas" rows={dashboard.accounts} columns={accountCols}/><Table title="Últimos lançamentos" rows={dashboard.latest} columns={[col('Data','effectiveDate',date),col('Descrição','description'),col('Tipo','direction',label),{title:'Valor',render:r=>r.entries?.map((e:Row)=>money(e.amount)).join(' / ')}]}/></>;
  if(page==='Irmãos'){
    const members=rows('members');
    const active=members.filter(member=>member.activity==='ACTIVE');
    const inactive=members.filter(inactiveMember);
    const unconfirmed=members.filter(member=>member.activity==='UNKNOWN'&&!inactiveMember(member));
    const memberActions=(r:Row)=><>
      {action(treasurer?'Ver cadastro e cobranças':'Ver',()=>void showMember(r.id))}
      {canManage&&action('Editar',async()=>{try{memberForm(await api('/members/'+r.id));}catch(e){setFailure((e as Error).message);}})}
      {treasurer&&action('Elegibilidade',()=>eligibility(r))}
    </>;
    content=<>
      {canManage&&<div className="toolbar"><button className="primary" onClick={()=>memberForm()}>Cadastrar irmão</button><label className="inline">Importar JSON<input type="file" accept="application/json,.json" onChange={e=>{void importFile(e.target.files?.[0]);e.target.value='';}}/></label></div>}<form className="toolbar" onSubmit={e=>{e.preventDefault();setIndex(1);setQuery(search);}}><input className="search" aria-label="Buscar irmão" placeholder="Nome ou identidade" value={search} onChange={e=>setSearch(e.target.value)}/><button>Buscar</button></form>
      <Table title={`Ativos confirmados (${active.length})`} rows={active} columns={memberCols} actions={memberActions}/>
      <Table title={`Atividade a confirmar (${unconfirmed.length})`} rows={unconfirmed} columns={memberCols} actions={memberActions}/>
      <details className="panel" key={query} open={query.trim()?true:undefined}>
        <summary>{`Inativos e afastados (${inactive.length})`}</summary>
        <Table title="Inativos e afastados confirmados ou indicados no cadastro" rows={inactive} columns={memberCols} actions={memberActions}/>
      </details>
    </>;
  }
  if(page==='Diretoria'){
    const transitionFrom=currentTerm??openTerms[0];
    const termFilter=historyTerm||currentTerm?.id||'all';
    const assignments=rows('assignments').filter(r=>termFilter==='all'||r.term.id===termFilter);
    content=<>
      <section className="panel">
        <h2>{currentTerm?'Gestão atual · '+currentTerm.ordinal:'Nenhuma gestão vigente hoje'}</h2>
        {currentTerm&&<p>{date(currentTerm.startsAt)} a {date(currentTerm.endsAt)}</p>}
        {master&&(transitionFrom
          ?action('Fazer passagem de gestão',()=>open('Encerrar '+transitionFrom.ordinal+' e abrir nova gestão',[
            field('ordinal','Nome ou número da nova gestão'),dateField('startsAt','Início da nova gestão',false,now())
          ],'/terms/'+transitionFrom.id+'/transition'))
          :action('Nova gestão',()=>open('Nova gestão',[
            field('ordinal','Nome ou número'),dateField('startsAt','Início'),dateField('endsAt','Fim',true)
          ],'/terms')))}
      </section>
      {canManage&&<div className="toolbar">
        {action('Novo cargo',()=>open('Novo cargo',[
          select('name','Cargo',operationalRoles.filter(option=>!rows('roles').some(role=>role.name===option.value))),
          field('exclusive','Cargo exclusivo','checkbox',false,true)
        ],'/roles'))}
        {action('Designar membro',()=>open('Designar membro',[
          person,select('roleId','Cargo',options(rows('roles').filter(role=>chapterRoles.includes(role.name)))),
          select('termId','Gestão',options(openTerms,'ordinal')),dateField('startsAt','Início'),dateField('endsAt','Fim',true)
        ],'/role-assignments'))}
      </div>}
      <Table title="Histórico de gestões" rows={rows('terms')} columns={[
        col('Gestão','ordinal'),col('Início','startsAt',date),col('Fim','endsAt',date),
        {title:'Situação',render:r=>r.closed?'Encerrada':r.id===currentTerm?.id?'Atual':'Fora da vigência atual'}
      ]}/>
      <label className="toolbar">Ver ocupantes da gestão
        <select className="search" value={termFilter} onChange={e=>setHistoryTerm(e.target.value)}>
          <option value="all">Todas as gestões</option>
          {rows('terms').map(r=><option key={r.id} value={r.id}>{r.ordinal}</option>)}
        </select>
      </label>
      <Table title="Designações" rows={assignments} columns={[{title:'Irmão',render:r=>r.member.name},{title:'Cargo',render:r=>r.role.name},{title:'Gestão',render:r=>r.term.ordinal},col('Início','startsAt',date),col('Fim','endsAt',date)]} actions={canManage?r=>!r.term.closed&&action('Encerrar',()=>open('Encerrar mandato',[dateField('endsAt','Fim',false,now()),reason],'/role-assignments/'+r.id+'/end')):undefined}/>
    </>;
  }
  if(page==='Caixa'){
    const selectedMovement=editor?.movement??blockedMovement;
    const missing=blockedMovement?movementPrerequisites(blockedMovement):[];
    content=<>
      {treasurer&&<>
        <div className="toolbar" role="group" aria-label="Tipo de movimentação">
          {movementTypes.map(type=><button key={type}
            className={selectedMovement===type?'primary':''} aria-pressed={selectedMovement===type}
            onClick={()=>movement(type)}>{label(type)}</button>)}
        </div>
        {blockedMovement&&missing.length>0&&<section className="panel">
          <h2>O que falta para registrar {label(blockedMovement).toLowerCase()}</h2>
          <ul aria-live="polite">{missing.map(item=><li key={item}>{item}</li>)}</ul>
          <div className="toolbar">
            {!openTerms.length&&<button onClick={()=>changePage('Diretoria')}>Ver gestões</button>}
            {(activeAccounts.length<(blockedMovement==='TRANSFER'?2:1)||
              (blockedMovement!=='TRANSFER'&&!category(blockedMovement).options?.length))&&
              <button onClick={()=>changePage('Configurações')}>Configurar contas e categorias</button>}
          </div>
          {!openTerms.length&&!master&&<p className="muted">O Mestre Conselheiro cadastra a gestão em Diretoria.</p>}
        </section>}
        {editor?.movement&&<DataForm key={editor.key} title={editor.title} fields={editor.fields}
          submit={editor.run} onCancel={()=>setEditor(null)}/>}
      </>}
      <Table title="Contas" rows={rows('accounts')} columns={accountCols}/><Table title="Livro de movimentações" rows={rows('transactions')} columns={transCols} actions={treasurer?r=>r.direction!=='REVERSAL'&&!r.reversals?.length&&action('Estornar',()=>{const key=crypto.randomUUID();open('Estornar lançamento',[term,effective,reason],'/transactions/'+r.id+'/reverse',v=>({...v,idempotencyKey:key}));}):undefined}/>{paginate('transactions')}
    </>;
  }
  if(page==='Cobranças')content=<>{treasurer&&<div className="toolbar"><button className="primary" onClick={batch}>Gerar mensalidades</button>{action('Cobrança individual',()=>open('Cobrança individual',[person,term,field('kind','Tipo'),dateField('competence','Competência'),dateField('dueDate','Vencimento'),event,amount],'/charges'))}</div>}<Table title={finance?'Obrigações registradas':'Minhas obrigações'} rows={rows('charges')} columns={chargeCols} actions={treasurer?r=><>{Number(r.balance)>0&&action('Conferir pagamento',()=>payment(r))}{r.status!=='CANCELLED'&&action('Ajustar',()=>open('Ajustar cobrança',[field('delta','Ajuste positivo ou negativo (R$)','money'),reason],'/charges/'+r.id+'/adjust'))}</>:undefined}/></>;
  if(page==='Eventos')content=<>{(treasurer||master)&&<div className="toolbar"><button className="primary" onClick={()=>open('Novo evento',[term,field('name','Nome'),field('objective','Objetivo','text',true),dateField('startsAt','Início'),dateField('endsAt','Fim',true),...(treasurer?[field('revenueTarget','Meta de receita (R$)','money',true)]:[])],'/events')}>Novo evento</button></div>}<Table title="Eventos" rows={rows('events')} columns={[col('Nome','name'),col('Objetivo','objective'),col('Início','startsAt',date),col('Estado','status',label)]} actions={r=><>{finance&&action('Resultado',async()=>{try{const result=await api<Row>('/events/'+r.id+'/summary');setDetail({event:r,...result});}catch(e){setFailure((e as Error).message);}})}{(treasurer||master)&&!['CLOSED','CANCELLED'].includes(r.status)&&action('Alterar estado',()=>open('Alterar estado',[select('status','Estado',choices(['PLANNED','ACTIVE','CANCELLED'])),reason],'/events/'+r.id+'/status'))}</>}/></>;
  if(page==='Ritualística')content=<RitualCalendar meetings={rows('meetings')} terms={rows('terms')} day={ritualDay} setDay={setRitualDay}
    onCreate={canManage?day=>open('Registrar reunião',[
      select('termId','Gestão',options(openTerms.filter(r=>day>=r.startsAt.slice(0,10)&&(!r.endsAt||day<=r.endsAt.slice(0,10))),'ordinal')),
      dateField('date','Data',false,day),field('category','Tipo de reunião'),
      field('summary','O que foi feito no dia','textarea',true)
    ],'/meetings'):undefined}
    onEdit={canManage?meeting=>open('Editar resumo · '+date(meeting.date),[
      field('summary','O que foi feito no dia','textarea',true,meeting.summary??'')
    ],'/meetings/'+meeting.id+'/summary',v=>({summary:v.summary??''}),'PUT'):undefined}/>;
  if(page==='Frequência')content=<>{canManage&&<div className="toolbar">{action('Nova reunião',()=>open('Nova reunião',[term,dateField('date','Data',false,now()),field('category','Categoria')],'/meetings'))}</div>}<Table title="Reuniões" rows={rows('meetings')} columns={[col('Data','date',date),col('Categoria','category')]} actions={r=>action('Presença',()=>void showAttendance(r.id))}/></>;
  if(page==='Relatórios')content=dashboard&&<><div className="toolbar">{action('Imprimir prestação de contas',()=>window.print())}</div><div className="grid"><div className="metric"><span>Patrimônio registrado</span><strong>{money(dashboard.balance)}</strong></div><div className="metric"><span>Disponível</span><strong>{money(dashboard.available)}</strong></div><div className="metric"><span>A receber</span><strong>{money(dashboard.receivable)}</strong></div></div><Table title="Saldos por conta" rows={dashboard.accounts} columns={accountCols}/><Table title="Movimentações" rows={rows('transactions')} columns={transCols}/>{paginate('transactions')}</>;
  if(page==='Configurações')content=<>{admin&&<><div className="toolbar">{action('Novo usuário',()=>open('Novo usuário',[field('email','E-mail','email'),field('password','Senha (mínimo de 12 caracteres)','password'),select('memberId','Vínculo com membro',options(rows('memberOptions')),true),...profiles.map(p=>field(p,label(p),'checkbox'))],'/users',v=>({email:v.email,password:v.password,...(v.memberId?{memberId:v.memberId}:{}),profiles:profiles.filter(p=>v[p])})))}</div><Table title="Usuários e permissões" rows={rows('users')} columns={[col('E-mail','email'),col('Perfis','profiles',formatProfiles),col('Ativo','active',v=>v?'Sim':'Não')]} actions={r=>action('Permissões',()=>open('Permissões',[field('active','Acesso ativo','checkbox',false,r.active),...accessProfiles(r.profiles).map(p=>field(p,label(p),'checkbox',false,r.profiles.includes(p)))],'/users/access',v=>({id:r.id,active:v.active,profiles:accessProfiles(r.profiles).filter(p=>v[p])})))}/></>}{treasurer&&<><div className="toolbar">{action('Nova conta',()=>open('Nova conta',[field('name','Nome'),select('kind','Tipo',choices(['CASH','BANK','RESERVE','INVESTMENT'])),field('available','Disponível para uso','checkbox',false,true),field('openingAmount','Saldo inicial (R$)','money',true),dateField('openingDate','Data do saldo inicial',true),field('evidence','Evidência do saldo inicial','text',true)],'/accounts',v=>({name:v.name,kind:v.kind,available:v.available,...(v.openingAmount!==undefined?{opening:{amount:v.openingAmount,effectiveDate:v.openingDate,evidence:v.evidence}}:{})})))}{action('Nova categoria',()=>open('Nova categoria',[field('name','Nome'),select('direction','Tipo',choices(['INCOME','EXPENSE']))],'/categories'))}</div><Table title="Contas" rows={rows('accounts')} columns={accountCols}/><Table title="Categorias" rows={rows('categories')} columns={[col('Nome','name'),col('Tipo','direction',label)]}/></>}</>;
  return <div className="shell">
    <a className="skip-link" href="#workspace-content">Ir para o conteúdo</a>
    <aside>
      <div className="brand"><img src="/brand/brasao-capitulo-transparente.png" alt=""/><div><strong>8 de Abril</strong><small>Capítulo nº 954</small></div></div>
      <button className="menu-toggle" aria-expanded={menuOpen} aria-controls="workspace-nav" onClick={()=>setMenuOpen(v=>!v)}>Menu</button>
      <nav id="workspace-nav" aria-label="Navegação principal" data-open={menuOpen}>
        {allowed.map(m=><button key={m.title} aria-current={page===m.title?'page':undefined} onClick={()=>changePage(m.title)}>{m.title}</button>)}
      </nav>
      <button className="logout" onClick={()=>void logout()}>Sair</button>
    </aside>
    <main id="workspace-content" tabIndex={-1}>
      <header className="workspace-heading"><h1 ref={heading} tabIndex={-1}>{page}</h1><span className="muted">{formatProfiles(actor.profiles)}</span></header>
      {failure&&<div role="alert" className="notice error">{failure}</div>}
      {notice&&<div role="status" className="notice">{notice}</div>}
    {editor&&!editor.movement&&<DataForm key={editor.key} title={editor.title} fields={editor.fields} submit={editor.run} onCancel={()=>setEditor(null)}/>}
    {preview&&<section className="panel"><h2>{preview.title}</h2><div className="grid">{Object.entries(preview.summary).filter(([k,v])=>k!=='fingerprint'&&typeof v==='number').map(([k,v])=><div key={k}><small>{({received:'Recebidos',unique:'Únicos',duplicates:'Duplicados',unchanged:'Já cadastrados',newMembers:'Novos membros',eligible:'Elegíveis',existing:'Já cobrados',newCharges:'Novas cobranças'} as Row)[k]??k}</small><p>{v}</p></div>)}</div>{preview.summary.conflicts?.length>0&&<p role="alert">Conflitos: {preview.summary.conflicts.map((r:Row)=>r.identity+' — '+r.reason).join('; ')}</p>}<div className="form-actions"><button className="primary" disabled={confirming||Boolean(preview.summary.conflicts?.length)} onClick={()=>void confirmPreview()}>{confirming?'Confirmando…':'Confirmar'}</button><button disabled={confirming} onClick={()=>setPreview(null)}>Cancelar</button></div></section>}
    {detail&&<section className="panel"><div className="toolbar"><h2>{detail.event?detail.event.name:detail.name}</h2><button onClick={()=>setDetail(null)}>Fechar</button></div>{detail.event?<div className="grid">{[['Receitas',detail.income],['Despesas',detail.expense],['Resultado',detail.result]].map(([k,v])=><div key={k}><small>{k}</small><p>{money(v)}</p></div>)}</div>:<><p>Identidade: {detail.identity??'—'} · {label(detail.activity)} · {detail.administrativeStatus??'Situação não informada'}</p><p>Frequência: {detail.frequency?.percent==null?'—':detail.frequency.percent.toFixed(1)+'%'} ({detail.frequency?.present??0}/{detail.frequency?.total??0})</p>{canManage&&<div className="toolbar">{action('Alterar atividade',()=>status(detail,'activity'))}{action('Alterar situação',()=>status(detail,'administrativeStatus'))}</div>}<Table title="Histórico de situação" rows={detail.history??[]} columns={[col('Dimensão','dimension'),col('Anterior','previous',label),col('Atual','next',label),col('Vigência','effectiveFrom',date),col('Motivo','reason')]}/><Table title="Cargos" rows={detail.assignments??[]} columns={[{title:'Cargo',render:r=>r.role.name},col('Início','startsAt',date),col('Fim','endsAt',date)]}/>{detail.charges&&<Table title="Cobranças do irmão" rows={detail.charges} columns={chargeCols}/>}{detail.eligibility&&<Table title="Elegibilidade de cobrança" rows={detail.eligibility} columns={[col('Elegibilidade','status',label),col('Vigência','effectiveFrom',date),col('Motivo','reason')]}/>}</>}</section>}
    {attendance&&<section className="panel"><h2>Presença · {date(attendance.meeting.date)}</h2><form onSubmit={async e=>{e.preventDefault();setAttendanceBusy(true);setFailure('');try{const form=new FormData(e.currentTarget);const records=attendance.members.map((m:Row)=>({memberId:m.id,status:form.get(m.id),reason:form.get(m.id+'-reason')||undefined}));await api('/meetings/'+attendance.meeting.id+'/attendance','PUT',records);setNotice('Presença salva.');await showAttendance(attendance.meeting.id);}catch(err){setFailure((err as Error).message);}finally{setAttendanceBusy(false);}}}><div className="table-wrap"><table><thead><tr><th>Irmão</th><th>Presença</th><th>Justificativa</th></tr></thead><tbody>{attendance.members.map((m:Row)=>{const old=attendance.attendance.find((a:Row)=>a.memberId===m.id);return <tr key={m.id}><td>{m.name}</td><td><select name={m.id} aria-label={'Presença de '+m.name} disabled={!canManage} defaultValue={old?.status??'UNRECORDED'}>{choices(['PRESENT','ABSENT','JUSTIFIED','UNRECORDED']).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></td><td><input name={m.id+'-reason'} aria-label={'Justificativa de '+m.name} disabled={!canManage} defaultValue={old?.reason??''}/></td></tr>;})}</tbody></table></div><div className="form-actions">{canManage&&<button className="primary" disabled={attendanceBusy}>Salvar presença</button>}<button type="button" onClick={()=>setAttendance(null)}>Fechar</button></div></form></section>}
    {busy?<p role="status" className="view-state">Carregando…</p>:loadError
      ?<div role="alert" className="notice error view-state">{loadError} <button onClick={()=>void load()}>Tentar novamente</button></div>
      :content}
  </main></div>;
}
