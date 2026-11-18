import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps} from 'react-native';
import {StatusBar} from 'expo-status-bar';
import {randomUUID} from 'expo-crypto';
import {api, login, logout, restore, clearSession, ApiError, type Actor} from './api';

type Row=Record<string,any>;
type Field={key:string;label:string;options?:{value:string;label:string}[];initial?:string;optional?:boolean;keyboard?:TextInputProps['keyboardType']};
type Values=Record<string,string>;
type Form={title:string;fields:Field[];submit:(v:Values)=>Promise<void>};
const roles={ADMIN:'Administrador',TREASURER:'Tesoureiro',MASTER_COUNCILOR:'Mestre Conselheiro',SECRETARY:'Escrivão',ADVISOR:'Consultor',MEMBER:'Irmão'};
const names:Record<string,string>={...roles,ACTIVE:'Ativo',INACTIVE:'Inativo',UNKNOWN:'Não informado',AWAY:'Afastado',YES:'Sim',NO:'Não',REVIEW:'A revisar',INCOME:'Entrada',EXPENSE:'Saída',TRANSFER:'Transferência',REVERSAL:'Estorno',PRESENT:'Presente',ABSENT:'Ausente',JUSTIFIED:'Justificado',UNRECORDED:'Não registrado',OPEN:'Em aberto',OVERDUE:'Vencida',PARTIAL:'Parcial',PAID:'Paga',EXEMPT:'Isenta',CANCELLED:'Cancelada',PLANNED:'Planejado',CLOSED:'Encerrado'};
const label=(v:string)=>names[v]??v;
const money=(v:string|number)=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=(v:string)=>v?.slice(0,10).split('-').reverse().join('/')??'—';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const manager=['MASTER_COUNCILOR','SECRETARY'], finance=['TREASURER','MASTER_COUNCILOR','ADVISOR'], readers=[...new Set([...manager,...finance])];
const can=(actor:Actor,roles:string[])=>roles.some(r=>actor.profiles.includes(r));
const options=(rows:Row[],key='name')=>rows.map(r=>({value:r.id,label:r[key]}));
const enums=(values:string[])=>values.map(value=>({value,label:label(value)}));
const choice=(key:string,label:string,options:Field['options'],optional=false):Field=>({key,label,options,optional});
const input=(key:string,label:string,initial?:string,optional=false,keyboard?:Field['keyboard']):Field=>({key,label,initial,optional,keyboard});
const sections=[{name:'Início',roles:finance},{name:'Caixa',roles:finance},{name:'Irmãos',roles:readers},{name:'Diretoria',roles:readers},{name:'Cobranças',roles:[...finance,'MEMBER']},{name:'Eventos',roles:readers},{name:'Presença',roles:readers},{name:'Usuários',roles:['ADMIN']}];

function Button({title,onPress,primary=false,disabled=false}:{title:string;onPress:()=>void;primary?:boolean;disabled?:boolean}){
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,primary&&styles.primary,disabled&&styles.disabled]}><Text style={[styles.buttonText,primary&&styles.white]}>{title}</Text></Pressable>;
}
function Editor({form,onClose,onSaved}:{form:Form;onClose:()=>void;onSaved:()=>void}){
  const [values,setValues]=useState<Values>(Object.fromEntries(form.fields.map(f=>[f.key,f.initial??'']))),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(){
    setError('');
    if(form.fields.some(f=>!f.optional&&!values[f.key]?.trim())){setError('Preencha os campos obrigatórios.');return;}
    const body=Object.fromEntries(Object.entries(values).filter(([,v])=>v!==''));
    setBusy(true);
    try{await form.submit(body);onSaved();}catch(e){setError(e instanceof Error?e.message:'Falha ao salvar.');}finally{setBusy(false);}
  }
  return <View style={styles.card}><Text style={styles.heading}>{form.title}</Text>{error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}{form.fields.map(f=><View key={f.key} style={styles.field}><Text style={styles.label}>{f.label}{f.optional?' (opcional)':''}</Text>{f.options?<View style={styles.wrap}>{f.optional&&<Button title="Nenhum" onPress={()=>setValues(v=>({...v,[f.key]:''}))} primary={!values[f.key]}/>}
    {f.options.map(o=><Button key={o.value} title={o.label} primary={values[f.key]===o.value} onPress={()=>setValues(v=>({...v,[f.key]:o.value}))}/>)}</View>:<TextInput accessibilityLabel={f.label} value={values[f.key]} keyboardType={f.keyboard} onChangeText={value=>setValues(v=>({...v,[f.key]:value}))} style={styles.input} autoCapitalize="none"/>}</View>)}<View style={styles.wrap}><Button title={busy?'Salvando…':'Salvar'} disabled={busy} primary onPress={()=>void submit()}/><Button title="Cancelar" disabled={busy} onPress={onClose}/></View></View>;
}
function Item({title,subtitle,children}:{title:string;subtitle?:string;children?:React.ReactNode}){return <View style={styles.card}><Text style={styles.itemTitle}>{title}</Text>{subtitle&&<Text style={styles.muted}>{subtitle}</Text>}{children}</View>;}
function Login({onLogin,error}:{onLogin:(actor:Actor)=>void;error:string}){
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[failure,setFailure]=useState(error);
  async function enter(){setBusy(true);setFailure('');try{onLogin(await login(email.trim(),password));}catch(e){setFailure((e as Error).message);}finally{setBusy(false);}}
  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.fill}><ScrollView contentContainerStyle={styles.login}><Image accessibilityLabel="Brasão do Capítulo 8 de Abril nº 954" source={require('./assets/brasao.png')} style={styles.headerImage} resizeMode="contain"/><Text style={styles.title}>Gestão Capitular</Text><Text style={styles.muted}>Acesso privado</Text>{failure&&<Text accessibilityRole="alert" style={styles.error}>{failure}</Text>}<TextInput style={styles.input} accessibilityLabel="E-mail" placeholder="E-mail" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail}/><TextInput style={styles.input} accessibilityLabel="Senha" placeholder="Senha" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword}/><Button primary title={busy?'Entrando…':'Entrar'} disabled={busy} onPress={()=>void enter()}/></ScrollView></KeyboardAvoidingView>;
}
export default function App(){
  const [actor,setActor]=useState<Actor|null>(null),[starting,setStarting]=useState(true),[error,setError]=useState('');
  useEffect(()=>{restore().then(setActor).catch(e=>setError((e as Error).message)).finally(()=>setStarting(false));},[]);
  return <View style={styles.root}><StatusBar style="dark"/>{starting?<ActivityIndicator/>:actor?<Workspace actor={actor} onExit={()=>setActor(null)}/>:<Login onLogin={setActor} error={error}/>}</View>;
}
function Workspace({actor,onExit}:{actor:Actor;onExit:()=>void}){
  const menu=sections.filter(s=>can(actor,s.roles)),[page,setPage]=useState(menu[0]?.name??''),[data,setData]=useState<Row>({}),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[form,setForm]=useState<Form|null>(null),[attendance,setAttendance]=useState<Row|null>(null),[marks,setMarks]=useState<Record<string,string>>({}),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[index,setIndex]=useState(1);
  const isTreasurer=can(actor,['TREASURER']),isManager=can(actor,manager),financial=can(actor,finance);
  const load=useCallback(async()=>{
    setBusy(true);setError('');
    try{
      const paths:Record<string,string>={};
      if(can(actor,readers))paths.terms='/terms';
      if(page==='Início')paths.dashboard='/dashboard';
      if(page==='Caixa')Object.assign(paths,{accounts:'/accounts',transactions:'/transactions?page='+index,categories:'/categories',events:'/events'});
      if(page==='Irmãos')paths.members='/members?page='+index+'&q='+encodeURIComponent(query);
      if(page==='Diretoria')Object.assign(paths,{roles:'/roles',assignments:'/role-assignments'});
      if(page==='Cobranças'){paths.charges='/charges';if(financial)Object.assign(paths,{accounts:'/accounts',categories:'/categories'});}
      if(page==='Eventos')paths.events='/events';
      if(page==='Presença')paths.meetings='/meetings';
      if(page==='Usuários')paths.users='/users';
      setData(Object.fromEntries(await Promise.all(Object.entries(paths).map(async([key,path])=>[key,await api(path)]))));
    }catch(e){if(e instanceof ApiError&&e.status===401){await clearSession();onExit();}else setError((e as Error).message);}finally{setBusy(false);}
  },[actor,page,index,query,financial,onExit]);
  useEffect(()=>{void load();},[load]);
  function go(name:string){setPage(name);setIndex(1);setData({});setForm(null);setAttendance(null);setNotice('');setQuery('');setSearch('');}
  function open(title:string,fields:Field[],path:string,transform:(v:Values)=>unknown=v=>v){setForm({title,fields,submit:async v=>{await api(path,'POST',transform(v));}});}
  const rows=(key:string):Row[]=>Array.isArray(data[key])?data[key]:data[key]?.items??[];
  const term=choice('termId','Gestão',options(rows('terms'),'ordinal'));
  const account=choice('accountId','Conta',options(rows('accounts')));
  const category=(kind:string)=>choice('categoryId','Categoria',options(rows('categories').filter(r=>r.direction===kind&&r.active)));
  const effective=input('effectiveDate','Data (AAAA-MM-DD)',today());
  const amount=(initial?:string)=>input('amount','Valor (R$)',initial,false,'decimal-pad');
  function movement(direction:string){const key=randomUUID();open(label(direction),[term,effective,input('description','Descrição'),account,...(direction==='TRANSFER'?[choice('destinationId','Destino',options(rows('accounts')))]:[category(direction),choice('eventId','Evento',options(rows('events')),true)]),amount()],'/transactions',v=>({...v,amount:v.amount.replace(',','.'),direction,idempotencyKey:key}));}
  function pay(r:Row){const key=randomUUID();open('Receber pagamento',[term,effective,input('description','Descrição'),account,category('INCOME'),amount(r.balance)],'/payments',v=>({...v,amount:v.amount.replace(',','.'),idempotencyKey:key,...(r.eventId?{eventId:r.eventId}:{}),allocations:[{chargeId:r.id,amount:v.amount.replace(',','.')}]}));}
  async function showAttendance(r:Row){try{const result=await api('/meetings/'+r.id+'/attendance');setAttendance(result);setMarks(Object.fromEntries(result.members.map((m:Row)=>[m.id,result.attendance.find((a:Row)=>a.memberId===m.id)?.status??'UNRECORDED'])));}catch(e){setError((e as Error).message);}}
  async function saveAttendance(){if(!attendance)return;setBusy(true);try{await api('/meetings/'+attendance.meeting.id+'/attendance','PUT',attendance.members.map((m:Row)=>({memberId:m.id,status:marks[m.id],reason:attendance.attendance.find((a:Row)=>a.memberId===m.id)?.reason??undefined})));setAttendance(null);setNotice('Presença salva.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const pagination=(key:string)=>data[key]?.total>50&&<View style={styles.wrap}><Button title="Anterior" disabled={index===1} onPress={()=>setIndex(i=>i-1)}/><Text style={styles.muted}>Página {index}</Text><Button title="Próxima" disabled={index*50>=data[key].total} onPress={()=>setIndex(i=>i+1)}/></View>;
  return <View style={styles.fill}><View style={styles.top}><Image source={require('./assets/brasao.png')} style={styles.logo} resizeMode="contain"/><View style={styles.fill}><Text style={styles.brand}>8 de Abril</Text><Text style={styles.muted}>Capítulo nº 954</Text></View><Button title="Sair" onPress={()=>void logout().catch(e=>setError((e as Error).message)).finally(onExit)}/></View>
    <ScrollView horizontal style={styles.navigation} contentContainerStyle={styles.wrap} showsHorizontalScrollIndicator={false}>{menu.map(m=><Button key={m.name} title={m.name} primary={m.name===page} onPress={()=>go(m.name)}/>)}</ScrollView>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}><Text style={styles.title}>{page}</Text>{error&&<Text style={styles.error} accessibilityRole="alert">{error}</Text>}{notice&&<Text style={styles.notice} accessibilityRole="alert">{notice}</Text>}<Button title="Atualizar" onPress={()=>void load()} disabled={busy}/>{form&&<Editor key={form.title} form={form} onClose={()=>setForm(null)} onSaved={()=>{setForm(null);setNotice('Registro salvo.');void load();}}/>}
      {busy?<ActivityIndicator color="#741c24"/>:<>
      {page==='Início'&&data.dashboard&&<>{[['Saldo total',data.dashboard.balance],['Disponível',data.dashboard.available],['A receber',data.dashboard.receivable]].map(([k,v])=><Item key={k} title={k}><Text style={styles.metric}>{money(v)}</Text></Item>)}{data.dashboard.accounts.map((a:Row)=><Item key={a.id} title={a.name} subtitle={money(a.balance)}/>)}</>}
      {page==='Caixa'&&<>{isTreasurer&&<View style={styles.wrap}>{['INCOME','EXPENSE','TRANSFER'].map(d=><Button key={d} title={label(d)} onPress={()=>movement(d)}/>)}</View>}{rows('accounts').map(a=><Item key={a.id} title={a.name} subtitle={money(a.balance)}/>)}<Text style={styles.heading}>Movimentações</Text>{rows('transactions').map(r=><Item key={r.id} title={r.description} subtitle={date(r.effectiveDate)+' · '+label(r.direction)+' · '+r.entries.map((e:Row)=>money(e.amount)).join(' / ')}/>)}{pagination('transactions')}</>}
      {page==='Irmãos'&&<><View style={styles.wrap}><TextInput style={[styles.input,styles.fill]} accessibilityLabel="Buscar irmão" placeholder="Nome ou identidade" value={search} onChangeText={setSearch}/><Button title="Buscar" onPress={()=>{setIndex(1);setQuery(search);}}/></View>{isManager&&<Button title="Cadastrar irmão" primary onPress={()=>open('Cadastrar irmão',[input('name','Nome completo'),input('identity','Identidade DeMolay',undefined,true),input('uf','UF',undefined,true)],'/members')}/>}
      {rows('members').map(r=><Item key={r.id} title={r.name} subtitle={(r.identity??'Sem identidade')+' · '+label(r.activity??'UNKNOWN')}>{isTreasurer&&<Button title="Elegibilidade" onPress={()=>open('Elegibilidade — '+r.name,[choice('status','Elegibilidade',enums(['YES','NO','REVIEW'])),input('effectiveFrom','Vigência (AAAA-MM-DD)',today()),input('reason','Motivo')],'/members/'+r.id+'/eligibility')}/>}</Item>)}{pagination('members')}</>}
      {page==='Diretoria'&&<>{rows('terms').map(r=><Item key={r.id} title={r.ordinal} subtitle={date(r.startsAt)+' a '+date(r.endsAt)}/>)}{rows('assignments').map(r=><Item key={r.id} title={r.role.name} subtitle={r.member.name+' · '+r.term.ordinal}/>)}</>}
      {page==='Cobranças'&&rows('charges').map(r=><Item key={r.id} title={r.member?.name??r.kind} subtitle={r.kind+' · '+date(r.dueDate)+' · '+label(r.status)}><Text style={styles.metric}>{money(r.balance)}</Text>{isTreasurer&&Number(r.balance)>0&&<Button title="Receber" primary onPress={()=>pay(r)}/>}</Item>)}
      {page==='Eventos'&&<>{(isTreasurer||can(actor,['MASTER_COUNCILOR']))&&<Button title="Novo evento" primary onPress={()=>open('Novo evento',[term,input('name','Nome'),input('startsAt','Data (AAAA-MM-DD)',today()),input('objective','Objetivo',undefined,true)],'/events')}/>}
      {rows('events').map(r=><Item key={r.id} title={r.name} subtitle={date(r.startsAt)+' · '+label(r.status)}/>)}</>}
      {page==='Presença'&&<>{isManager&&<Button title="Nova reunião" primary onPress={()=>open('Nova reunião',[term,input('date','Data (AAAA-MM-DD)',today()),input('category','Categoria')],'/meetings')}/>}
      {attendance?<View><Text style={styles.heading}>Presença — {date(attendance.meeting.date)}</Text>{attendance.members.map((m:Row)=><Item key={m.id} title={m.name}><View style={styles.wrap}>{['PRESENT','ABSENT','JUSTIFIED','UNRECORDED'].map(status=><Button key={status} disabled={!isManager} primary={marks[m.id]===status} title={label(status)} onPress={()=>setMarks(v=>({...v,[m.id]:status}))}/>)}</View></Item>)}{isManager&&<Button primary title="Salvar presença" onPress={()=>void saveAttendance()}/>}<Button title="Fechar" onPress={()=>setAttendance(null)}/></View>:rows('meetings').map(r=><Item key={r.id} title={r.category} subtitle={date(r.date)}><Button title="Presença" onPress={()=>void showAttendance(r)}/></Item>)}</>}
      {page==='Usuários'&&rows('users').map(r=><Item key={r.id} title={r.email} subtitle={r.profiles.map(label).join(', ')+' · '+(r.active?'Ativo':'Inativo')}/>)}
      {((page==='Cobranças'&&!rows('charges').length)||(page==='Irmãos'&&!rows('members').length)||(page==='Eventos'&&!rows('events').length)||(page==='Presença'&&!rows('meetings').length))&&<Text style={styles.muted}>Nenhum registro encontrado.</Text>}
      </>}
    </ScrollView>
  </View>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:'#f8f5ef',paddingTop:Platform.OS==='android'?42:55},fill:{flex:1},login:{padding:24,gap:16,alignItems:'stretch'},headerImage:{width:'100%',height:110},top:{paddingHorizontal:16,paddingBottom:12,flexDirection:'row',alignItems:'center',gap:10},logo:{width:42,height:42},brand:{fontSize:20,fontWeight:'600',color:'#741c24'},title:{fontSize:28,color:'#252322',fontWeight:'600'},heading:{fontSize:19,fontWeight:'600',color:'#252322'},navigation:{flexGrow:0,paddingHorizontal:12,paddingBottom:8},content:{padding:16,gap:12,paddingBottom:40},wrap:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},card:{backgroundColor:'#fffefb',borderWidth:1,borderColor:'#e4ddd2',borderRadius:8,padding:14,gap:8},itemTitle:{fontSize:16,fontWeight:'600',color:'#252322'},metric:{fontSize:25,fontWeight:'600',color:'#741c24'},muted:{color:'#6b625b'},button:{minHeight:44,justifyContent:'center',alignItems:'center',paddingHorizontal:13,paddingVertical:9,borderColor:'#e4ddd2',borderWidth:1,borderRadius:6,backgroundColor:'#fffefb'},primary:{backgroundColor:'#741c24',borderColor:'#741c24'},buttonText:{fontWeight:'500',color:'#252322'},white:{color:'white'},disabled:{opacity:0.5},input:{minHeight:46,borderColor:'#bdb5aa',borderWidth:1,borderRadius:6,padding:10,backgroundColor:'white',color:'#252322'},field:{gap:6},label:{color:'#252322',fontWeight:'500'},error:{backgroundColor:'#f9e6e7',color:'#8d2029',padding:10,borderRadius:6},notice:{backgroundColor:'#e8f1ea',color:'#21503a',padding:10,borderRadius:6}});
