'use client';
import { date } from './api-client';
import type { Row } from './components';

const weekdayNames=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const monthFormat=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});

export function RitualCalendar({meetings,terms,day,setDay,onCreate,onEdit}:{
  meetings:Row[];
  terms:Row[];
  day:string;
  setDay:(day:string)=>void;
  onCreate?: (day:string)=>void;
  onEdit?: (meeting:Row)=>void;
}){
  const month=day.slice(0,7);
  const [year,monthNumber]=month.split('-').map(Number);
  const firstDay=new Date(Date.UTC(year,monthNumber-1,1));
  const days=new Date(Date.UTC(year,monthNumber,0)).getUTCDate();
  const canCreate=terms.some(term=>!term.closed&&day>=term.startsAt.slice(0,10)&&
    (!term.endsAt||day<=term.endsAt.slice(0,10)));
  const byDay=new Map<string,Row[]>();
  for(const meeting of meetings){
    const key=meeting.date.slice(0,10);
    byDay.set(key,[...(byDay.get(key)??[]),meeting]);
  }
  function shiftMonth(offset:number){
    const next=new Date(Date.UTC(year,monthNumber-1+offset,1)).toISOString().slice(0,7);
    setDay(next+'-01');
  }
  return <>
    <section className="panel">
      <div className="calendar-header">
        <button aria-label="Mês anterior" onClick={()=>shiftMonth(-1)}>‹</button>
        <h2 aria-live="polite">{monthFormat.format(firstDay)}</h2>
        <button aria-label="Próximo mês" onClick={()=>shiftMonth(1)}>›</button>
      </div>
      <div className="calendar">
        {weekdayNames.map(name=><span key={name}>{name}</span>)}
        {Array.from({length:firstDay.getUTCDay()},(_,i)=><span key={'empty-'+i} aria-hidden="true"/>)}
        {Array.from({length:days},(_,i)=>{
          const key=month+'-'+String(i+1).padStart(2,'0');
          const count=byDay.get(key)?.length??0;
          return <button key={key} aria-pressed={key===day} className={key===day?'primary':''}
            aria-label={date(key)+(count?' · '+count+(count===1?' reunião':' reuniões'):'')}
            onClick={()=>setDay(key)}>{i+1}{count>0&&<span aria-hidden="true"> ●</span>}</button>;
        })}
      </div>
    </section>
    <section className="panel">
      <div className="toolbar">
        <h2>Reuniões de {date(day)}</h2>
        {onCreate&&canCreate&&<button onClick={()=>onCreate(day)}>Registrar reunião</button>}
      </div>
      {onCreate&&!canCreate&&<p className="muted">Para registrar neste dia, é preciso uma gestão aberta que inclua essa data.</p>}
      {!(byDay.get(day)?.length)&&<p className="muted">Nenhuma reunião registrada neste dia.</p>}
      {byDay.get(day)?.map(meeting=>{
        const term=terms.find(item=>item.id===meeting.termId);
        return <article className="ritual-entry" key={meeting.id}>
          <h3>{meeting.category}</h3>
          {term&&<small>Gestão {term.ordinal}</small>}
          <p className="ritual-summary">{meeting.summary||'Resumo ainda não registrado.'}</p>
          {onEdit&&term&&!term.closed&&<button onClick={()=>onEdit(meeting)}>Editar resumo</button>}
        </article>;
      })}
    </section>
  </>;
}
