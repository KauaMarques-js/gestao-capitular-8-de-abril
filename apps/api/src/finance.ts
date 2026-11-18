import { Body, Controller, Get, Inject, Module, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthModule, SessionGuard } from './auth';
import { Database } from './database';
import { type AuthRequest, type Actor, audit, civil, conflict, ensureFound, parse, permit, positiveMoney, signedMoney, text, today, uid } from './common';
import { Prisma } from './generated/prisma/client';
import { Direction, EventStatus, Profile } from './generated/prisma/enums';

const zero=()=>new Prisma.Decimal(0);
const sum=(values:Prisma.Decimal[])=>values.reduce((a,b)=>a.plus(b),zero());
const fingerprint=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const readers=[Profile.TREASURER,Profile.MASTER_COUNCILOR,Profile.ADVISOR] as const;
const base=z.object({termId:uid,effectiveDate:civil,description:text,idempotencyKey:uid,eventId:uid.optional(),categoryId:uid.optional()});
const movement=base.extend({direction:z.enum([Direction.INCOME,Direction.EXPENSE,Direction.TRANSFER]),accountId:uid,destinationId:uid.optional(),amount:positiveMoney});
const payment=base.extend({externalPaymentVerified:z.literal(true,{error:'Confirme que o pagamento já foi realizado e conferido.'}),accountId:uid,amount:positiveMoney,allocations:z.array(z.object({chargeId:uid,amount:positiveMoney})).min(1).max(100)});
const chargeInput=z.object({memberId:uid,termId:uid,kind:text,competence:civil,dueDate:civil,amount:positiveMoney,eventId:uid.optional()});
const batchInput=chargeInput.omit({memberId:true,kind:true,eventId:true});
type Tx=Prisma.TransactionClient;
type ChargeData={amount:Prisma.Decimal;cancelled:boolean;dueDate:Date;allocations:{amount:Prisma.Decimal}[];adjustments:{delta:Prisma.Decimal}[]};
function chargeState(c:ChargeData){
  const due=c.amount.plus(sum(c.adjustments.map(a=>a.delta)));
  const paid=sum(c.allocations.map(a=>a.amount));
  const balance=c.cancelled?zero():due.minus(paid);
  return {due:due.toFixed(2),paid:paid.toFixed(2),balance:balance.toFixed(2),status:c.cancelled?'CANCELLED':due.eq(0)?'EXEMPT':balance.eq(0)?'PAID':paid.gt(0)?'PARTIAL':c.dueDate<today()?'OVERDUE':'OPEN'};
}
async function validateTerm(tx:Tx,id:string,date?:Date){
  const term=ensureFound(await tx.term.findUnique({where:{id}}));
  if(term.closed||(date&&(date<term.startsAt||(term.endsAt&&date>term.endsAt))))conflict('Data ou gestão indisponível.');
  return term;
}
async function validateEvent(tx:Tx,id:string|undefined,termId:string){
  if(!id)return;
  const event=ensureFound(await tx.event.findUnique({where:{id}}));
  if(event.termId!==termId||event.status===EventStatus.CLOSED||event.status===EventStatus.CANCELLED)conflict('Evento indisponível ou de outra gestão.');
}
async function validateAccount(tx:Tx,id:string,date:Date){
  const account=ensureFound(await tx.account.findUnique({where:{id},include:{openings:true}}));
  if(!account.active)conflict('Conta desativada.');
  if(account.openings.some(o=>o.effectiveDate>date))conflict('Data anterior à abertura da conta.');
}
async function replay(tx:Tx,actor:Actor,key:string,hash:string){
  const item=await tx.ledgerTransaction.findUnique({where:{chapterId_idempotencyKey:{chapterId:actor.chapterId,idempotencyKey:key}},include:{entries:true,allocations:true}});
  if(item&&item.requestHash!==hash)conflict('Chave de operação utilizada com conteúdo diferente.');
  return item;
}
async function record(tx:Tx,actor:Actor,data:{termId:string;effectiveDate:Date;description:string;idempotencyKey:string;eventId?:string|null;categoryId?:string|null;direction:Direction;reversalOf?:string;requestHash:string},entries:{accountId:string;amount:Prisma.Decimal}[],allocations:{chargeId:string;amount:Prisma.Decimal}[]=[]){
  const item=await tx.ledgerTransaction.create({data:{...data,chapterId:actor.chapterId,actorId:actor.id}});
  await tx.ledgerEntry.createMany({data:entries.map(e=>({...e,chapterId:actor.chapterId,transactionId:item.id}))});
  if(allocations.length)await tx.paymentAllocation.createMany({data:allocations.map(a=>({...a,chapterId:actor.chapterId,transactionId:item.id}))});
  await audit(tx,actor,'CONFIRM','LedgerTransaction',item.id,{direction:data.direction,...(data.direction===Direction.INCOME&&allocations.length?{externalPaymentVerified:true}:{})});
  return ensureFound(await tx.ledgerTransaction.findUnique({where:{id:item.id},include:{entries:true,allocations:true}}));
}
async function balances(tx:Tx){
  const accounts=await tx.account.findMany({include:{openings:true,entries:{select:{amount:true}}},orderBy:{name:'asc'}});
  return accounts.map(({openings,entries,...a})=>({...a,balance:sum([...openings.map(o=>o.amount),...entries.map(e=>e.amount)]).toFixed(2)}));
}

@Controller()
@UseGuards(SessionGuard)
class FinanceController {
  constructor(@Inject(Database) private readonly db:Database){}
  @Get('accounts') accounts(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,balances);
  }
  @Post('accounts') account(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const input=parse(z.object({name:text,kind:z.enum(['CASH','BANK','RESERVE','INVESTMENT']),available:z.boolean(),opening:z.object({effectiveDate:civil,amount:signedMoney,evidence:text}).optional()}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const {opening,...data}=input;
      const item=await tx.account.create({data:{...data,chapterId:req.actor.chapterId}});
      if(opening)await tx.accountOpening.create({data:{...opening,chapterId:req.actor.chapterId,accountId:item.id,actorId:req.actor.id}});
      await audit(tx,req.actor,'CREATE','Account',item.id);
      return item;
    },true);
  }
  @Get('categories') categories(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.category.findMany({orderBy:{name:'asc'}}));
  }
  @Post('categories') category(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const input=parse(z.object({name:text,direction:z.enum([Direction.INCOME,Direction.EXPENSE])}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const item=await tx.category.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'CREATE','Category',item.id);
      return item;
    });
  }
  @Get('transactions') transactions(@Req() req:AuthRequest,@Query('page') page='1'){
    permit(req.actor,...readers);
    const p=parse(z.coerce.number().int().min(1).max(10000),page);
    return this.db.scoped(req.actor.chapterId,async tx=>({items:await tx.ledgerTransaction.findMany({include:{entries:{include:{account:{select:{name:true}}}},category:true,event:{select:{name:true}},reversals:{select:{id:true}}},orderBy:[{effectiveDate:'desc'},{createdAt:'desc'}],skip:(p-1)*50,take:50}),total:await tx.ledgerTransaction.count(),page:p}));
  }
  @Post('transactions') transaction(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const input=parse(movement.strict(),body);
    const {accountId,destinationId,amount,...data}=input;
    if(input.direction===Direction.TRANSFER?(!destinationId||accountId===destinationId||data.eventId||data.categoryId):!!destinationId)conflict('Contas ou classificação incompatíveis com o tipo.');
    const requestHash=fingerprint({operation:'movement',input});
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const old=await replay(tx,req.actor,data.idempotencyKey,requestHash);
      if(old)return old;
      await validateTerm(tx,data.termId,data.effectiveDate);
      await validateEvent(tx,data.eventId,data.termId);
      await validateAccount(tx,accountId,data.effectiveDate);
      if(data.categoryId){
        const category=ensureFound(await tx.category.findUnique({where:{id:data.categoryId}}));
        if(!category.active||category.direction!==data.direction)conflict('Categoria incompatível.');
      }
      if(destinationId)await validateAccount(tx,destinationId,data.effectiveDate);
      if(data.direction!==Direction.TRANSFER&&!data.categoryId)conflict('Selecione a categoria.');
      const entries=[{accountId,amount:data.direction===Direction.INCOME?amount:amount.negated()}];
      if(destinationId)entries.push({accountId:destinationId,amount});
      return record(tx,req.actor,{...data,requestHash},entries);
    },true);
  }
  @Post('payments') payment(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const {externalPaymentVerified: _verified,...input}=parse(payment.strict(),body);
    if(new Set(input.allocations.map(a=>a.chargeId)).size!==input.allocations.length)conflict('Cobrança repetida.');
    if(!sum(input.allocations.map(a=>a.amount)).eq(input.amount))conflict('Distribua todo o valor do recebimento entre as cobranças.');
    const requestHash=fingerprint({operation:'payment',input});
    const {accountId,amount,allocations,...data}=input;
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const old=await replay(tx,req.actor,data.idempotencyKey,requestHash);
      if(old)return old;
      await validateTerm(tx,data.termId,data.effectiveDate);
      await validateAccount(tx,accountId,data.effectiveDate);
      await validateEvent(tx,data.eventId,data.termId);
      if(!data.categoryId)conflict('Selecione a categoria do recebimento.');
      const category=ensureFound(await tx.category.findUnique({where:{id:data.categoryId}}));
      if(!category.active||category.direction!==Direction.INCOME)conflict('Categoria incompatível.');
      let memberId:string|undefined;
      for(const allocation of allocations){
        const charge=ensureFound(await tx.charge.findUnique({where:{id:allocation.chargeId},include:{allocations:true,adjustments:true}}));
        if(charge.cancelled||allocation.amount.gt(chargeState(charge).balance)||(charge.eventId??null)!==(data.eventId??null)||(memberId&&charge.memberId!==memberId))conflict('Cobrança inválida, incompatível ou valor maior que o saldo.');
        memberId=charge.memberId;
      }
      return record(tx,req.actor,{...data,direction:Direction.INCOME,requestHash},[{accountId,amount}],allocations);
    },true);
  }
  @Post('transactions/:id/reverse') reverse(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const originalId=parse(uid,id);
    const input=parse(z.object({termId:uid,effectiveDate:civil,reason:text,idempotencyKey:uid}),body);
    const requestHash=fingerprint({operation:'reverse',originalId,input});
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const old=await replay(tx,req.actor,input.idempotencyKey,requestHash);
      if(old)return old;
      const original=ensureFound(await tx.ledgerTransaction.findUnique({where:{id:originalId},include:{entries:true,allocations:true,reversals:true}}));
      if(original.direction===Direction.REVERSAL||original.reversals.length||input.effectiveDate<original.effectiveDate)conflict('Estorno inválido ou já realizado.');
      await validateTerm(tx,input.termId,input.effectiveDate);
      return record(tx,req.actor,{termId:input.termId,effectiveDate:input.effectiveDate,description:input.reason,idempotencyKey:input.idempotencyKey,direction:Direction.REVERSAL,eventId:original.eventId,categoryId:original.categoryId,reversalOf:original.id,requestHash},original.entries.map(e=>({accountId:e.accountId,amount:e.amount.negated()})),original.allocations.map(a=>({chargeId:a.chargeId,amount:a.amount.negated()})));
    },true);
  }
  @Get('charges') charges(@Req() req:AuthRequest,@Query('memberId') memberId?:string){
    const individual=!readers.some(p=>req.actor.profiles.includes(p));
    if(individual)permit(req.actor,Profile.MEMBER);
    const filter=individual?req.actor.memberId:memberId?parse(uid,memberId):undefined;
    if(individual&&!filter)conflict('Conta sem vínculo.');
    return this.db.scoped(req.actor.chapterId,async tx=>(await tx.charge.findMany({where:filter?{memberId:filter}:{},include:{member:{select:{id:true,name:true}},allocations:true,adjustments:true},orderBy:{dueDate:'asc'}})).map(({allocations,adjustments,...c})=>({...c,...chargeState({...c,allocations,adjustments})})));
  }
  @Post('charges') charge(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const input=parse(chargeInput,body);
    if(input.kind==='MENSALIDADE'&&input.competence.getUTCDate()!==1)conflict('Competência deve ser o primeiro dia do mês.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      await validateTerm(tx,input.termId,input.competence);
      await validateEvent(tx,input.eventId,input.termId);
      ensureFound(await tx.member.findUnique({where:{id:input.memberId}}));
      const item=await tx.charge.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'CREATE','Charge',item.id);
      return item;
    },true);
  }
  private batch(req:AuthRequest,body:unknown,expected?:string){
    permit(req.actor,Profile.TREASURER);
    const input=parse(batchInput,body);
    if(input.competence.getUTCDate()!==1)conflict('Competência deve ser o primeiro dia do mês.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      await validateTerm(tx,input.termId,input.competence);
      const eligibility=await tx.memberEligibility.findMany({where:{status:'YES',effectiveFrom:{lte:input.competence},OR:[{effectiveTo:null},{effectiveTo:{gte:input.competence}}]},select:{memberId:true}});
      const ids=[...new Set(eligibility.map(e=>e.memberId))].sort();
      const existing=await tx.charge.findMany({where:{kind:'MENSALIDADE',competence:input.competence,memberId:{in:ids}},select:{memberId:true}});
      const pending=ids.filter(id=>!existing.some(c=>c.memberId===id));
      const hash=fingerprint({input,pending});
      if(expected!==undefined){
        if(expected!==hash)conflict('Prévia alterada. Revise novamente.');
        if(pending.length)await tx.charge.createMany({data:pending.map(memberId=>({...input,chapterId:req.actor.chapterId,memberId,kind:'MENSALIDADE'}))});
        await audit(tx,req.actor,'BATCH','Charge',undefined,{created:pending.length});
      }
      return {eligible:ids.length,existing:existing.length,newCharges:pending.length,fingerprint:hash};
    },true);
  }
  @Post('charges/batch/preview') batchPreview(@Req() req:AuthRequest,@Body() body:unknown){return this.batch(req,body);}
  @Post('charges/batch/commit') batchCommit(@Req() req:AuthRequest,@Body() body:unknown){
    const input=parse(z.object({fingerprint:z.string().regex(/^[a-f0-9]{64}$/),data:z.unknown()}),body);
    return this.batch(req,input.data,input.fingerprint);
  }
  @Post('charges/:id/adjust') adjustment(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER);
    const input=parse(z.object({delta:signedMoney.refine(d=>!d.isZero()),reason:text}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const c=ensureFound(await tx.charge.findUnique({where:{id:parse(uid,id)},include:{allocations:true,adjustments:true}}));
      if(c.cancelled||new Prisma.Decimal(chargeState(c).balance).plus(input.delta).lt(0))conflict('Ajuste inferior ao saldo permitido.');
      const item=await tx.chargeAdjustment.create({data:{...input,chapterId:req.actor.chapterId,chargeId:c.id,actorId:req.actor.id}});
      await audit(tx,req.actor,'ADJUST','Charge',c.id,{adjustmentId:item.id});
      return item;
    },true);
  }
  @Get('events/:id/summary') eventSummary(@Req() req:AuthRequest,@Param('id') id:string){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const event=ensureFound(await tx.event.findUnique({where:{id:parse(uid,id)}}));
      const records=await tx.ledgerTransaction.findMany({where:{eventId:event.id},include:{entries:true,original:{select:{direction:true}}}});
      const income=sum(records.filter(r=>(r.original?.direction??r.direction)===Direction.INCOME).flatMap(r=>r.entries.map(e=>e.amount)));
      const expense=sum(records.filter(r=>(r.original?.direction??r.direction)===Direction.EXPENSE).flatMap(r=>r.entries.map(e=>e.amount))).negated();
      const result=income.minus(expense);
      return {eventId:event.id,income:income.toFixed(2),expense:expense.toFixed(2),result:result.toFixed(2),margin:income.gt(0)?result.div(income).times(100).toFixed(2):null};
    });
  }
  @Get('dashboard') dashboard(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const accounts=await balances(tx);
      const charges=await tx.charge.findMany({include:{allocations:true,adjustments:true}});
      const receivable=sum(charges.map(c=>new Prisma.Decimal(chargeState(c).balance)));
      const latest=await tx.ledgerTransaction.findMany({include:{entries:true},orderBy:[{effectiveDate:'desc'},{createdAt:'desc'}],take:5});
      return {balance:sum(accounts.map(a=>new Prisma.Decimal(a.balance))).toFixed(2),available:sum(accounts.filter(a=>a.available).map(a=>new Prisma.Decimal(a.balance))).toFixed(2),receivable:receivable.toFixed(2),accounts,latest};
    });
  }
}

export { chargeState };
@Module({imports:[AuthModule],controllers:[FinanceController]})
export class FinanceModule {}
