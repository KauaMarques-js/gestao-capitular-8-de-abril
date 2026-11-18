'use client';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { label } from './api-client';

export type Row = Record<string, any>;
export type Field = { key: string; title: string; type?: 'text'|'date'|'email'|'password'|'money'|'select'|'checkbox'|'textarea'; options?: {value:string;label:string}[]; optional?: boolean; requiredChecked?: boolean; initial?: string|boolean };
export type FormValues = Record<string, string|boolean>;
export const choices = (values: string[]) => values.map(value => ({value,label:label(value)}));
export const options = (rows: Row[], key = 'name') => rows.map(row => ({ value:row.id,label:String(row[key]??row.id) }));
export const field = (key: string,title: string,type: Field['type']='text',optional=false,initial?:string|boolean):Field => ({key,title,type,optional,initial});
export const select = (key:string,title:string,options:Field['options'],optional=false):Field => ({key,title,type:'select',options,optional});
export function DataForm({title,fields,submit,onCancel,button='Salvar'}:{title:string;fields:Field[];submit:(values:FormValues)=>Promise<void>;onCancel?:()=>void;button?:string}) {
  const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  const heading=useRef<HTMLHeadingElement>(null);
  const titleId=useId();
  const missingChoice=fields.some(f=>f.type==='select'&&!f.optional&&!f.options?.length);
  useEffect(()=>{heading.current?.focus();},[]);
  async function handle(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy||missingChoice)return;
    setBusy(true);setError('');
    const data=new FormData(event.currentTarget); const values:FormValues={};
    for (const f of fields) {
      if(f.type==='checkbox') values[f.key]=data.has(f.key);
      else { const v=String(data.get(f.key)??''); if(v!==''||!f.optional) values[f.key]=f.type==='money'?v.replace(',','.'):v; }
    }
    try { await submit(values); } catch(e) {setError(e instanceof Error?e.message:'Falha na operação.');} finally{setBusy(false);}
  }
  return <section className="panel form-panel" aria-labelledby={titleId}>
    <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
    <form onSubmit={handle} onInput={()=>{if(error)setError('');}}>
    {error&&<div role="alert" className="notice error">{error}</div>}
    <fieldset className="grid form-fields" disabled={busy}>{fields.map(f=>f.type==='checkbox'?<label className="check" key={f.key}><input name={f.key} type="checkbox" required={f.requiredChecked} defaultChecked={Boolean(f.initial)} /><span>{f.title}</span></label>:<label key={f.key}><span>{f.title}{f.optional?' (opcional)':''}</span>{f.type==='select'?<select name={f.key} aria-label={f.title} required={!f.optional} defaultValue={String(f.initial??'')}><option value="">{f.options?.length?(f.optional?'Sem seleção':'Selecione'):(f.optional?'Sem opções':'Cadastro necessário')}</option>{f.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:f.type==='textarea'?<textarea name={f.key} rows={5} maxLength={5000} required={!f.optional} defaultValue={String(f.initial??'')}/>:<input name={f.key} type={f.type==='money'?'text':f.type??'text'} inputMode={f.type==='money'?'decimal':undefined} pattern={f.type==='money'?'[-]?[0-9]+([.,][0-9]{1,2})?':undefined} autoComplete={f.type==='password'?'new-password':undefined} required={!f.optional} defaultValue={String(f.initial??'')} />}</label>)}</fieldset>
    {missingChoice&&<p className="muted">Preencha os cadastros indicados antes de salvar.</p>}
    <span className="sr-only" role="status">{busy?'Salvando…':''}</span>
    <div className="form-actions"><button className="primary" disabled={busy||missingChoice}>{busy?'Salvando…':button}</button>{onCancel&&<button type="button" disabled={busy} onClick={onCancel}>Cancelar</button>}</div>
  </form></section>;
}
export function Table({title,rows,columns,actions}:{title:string;rows:Row[];columns:{title:string;render:(row:Row)=>ReactNode}[];actions?:(row:Row)=>ReactNode}) {
  const titleId=useId();
  return <section className="panel data-panel" aria-labelledby={titleId}>
    <h2 id={titleId}>{title}</h2>
    {rows.length===0?<p className="empty">Sem registros.</p>:<div className="table-wrap" tabIndex={0} role="region" aria-labelledby={titleId}>
      <table>
        <thead><tr>{columns.map(c=><th key={c.title} scope="col">{c.title}</th>)}{actions&&<th scope="col">Ações</th>}</tr></thead>
        <tbody>{rows.map((r,i)=><tr key={r.id??i}>
          {columns.map(c=><td key={c.title}>{c.render(r)}</td>)}
          {actions&&<td><div className="actions">{actions(r)}</div></td>}
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
export const col=(title:string,key:string,format?:(value:any)=>ReactNode)=>({title,render:(r:Row)=>format?format(r[key]):r[key]??'—'});
