import { Body, Controller, Get, Inject, Module, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Database } from './database';
import { AuthModule, SessionGuard } from './auth';
import { type AuthRequest, audit, civil, conflict, ensureFound, optionalText, parse, permit, requireDateOrder, text, uid, today } from './common';
import { Activity, Eligibility, Profile } from './generated/prisma/enums';

const manager = [Profile.MASTER_COUNCILOR,Profile.SECRETARY] as const;
const readers = [...manager,Profile.TREASURER,Profile.ADVISOR] as const;
const memberInput = z.object({
  name:text,identity:z.string().trim().regex(/^\d+$/).max(40).optional().nullable(),
  uf:z.string().trim().length(2).optional().nullable(),organization:optionalText,
  administrativeStatus:optionalText,activity:z.enum(Activity).default(Activity.UNKNOWN),
  joinedAt:civil.optional().nullable(),leftAt:civil.optional().nullable()
}).strict();
const sourceRow = z.object({
  nome_completo:text,identidade_demolay:z.string().trim().regex(/^\d+$/).max(40),
  uf:z.string().trim().length(2).optional().nullable(),organizacao:optionalText,
  cargo_origem:optionalText,situacao_administrativa_origem:optionalText
});
const source = z.object({membros:z.array(sourceRow).max(1000)});
type SourceRow = z.infer<typeof sourceRow>;

function normalize(rows: SourceRow[]) {
  const byId=new Map<string,SourceRow>();
  const errors: {identity:string;reason:string}[]=[];
  let duplicates=0;
  for(const row of rows) {
    const previous=byId.get(row.identidade_demolay);
    if(previous) {
      if(JSON.stringify(previous)!==JSON.stringify(row)) errors.push({identity:row.identidade_demolay,reason:'Identidade repetida com dados divergentes.'});
      else duplicates++;
    } else byId.set(row.identidade_demolay,row);
  }
  return {rows:[...byId.values()],errors,duplicates};
}
@Controller('members')
@UseGuards(SessionGuard)
class MembersController {
  constructor(@Inject(Database) private readonly db:Database){}
  @Get()
  list(@Req() req:AuthRequest,@Query('q') q='',@Query('page') page='1') {
    permit(req.actor,...readers,Profile.ADMIN);
    const index=parse(z.coerce.number().int().min(1).max(10000),page);
    const search=parse(z.string().max(100),q);
    const adminOnly=!readers.some(p=>req.actor.profiles.includes(p));
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const where={chapterId:req.actor.chapterId,...(search?{OR:[{name:{contains:search,mode:'insensitive' as const}},{identity:{contains:search}}]}:{})};
      const select={id:true,name:true,identity:true,...(!adminOnly?{administrativeStatus:true,activity:true,sourceRole:true,organization:true,uf:true}: {})};
      const [items,total]=await Promise.all([tx.member.findMany({where,select,orderBy:{name:'asc'},skip:(index-1)*50,take:50}),tx.member.count({where})]);
      return {items,total,page:index};
    });
  }
  @Get(':id')
  detail(@Req() req:AuthRequest,@Param('id') id:string) {
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,async tx=>ensureFound(await tx.member.findUnique({where:{chapterId_id:{chapterId:req.actor.chapterId,id:parse(uid,id)}},include:{history:{orderBy:{createdAt:'desc'}},assignments:{include:{role:true,term:true}},...(req.actor.profiles.includes(Profile.TREASURER)||req.actor.profiles.includes(Profile.MASTER_COUNCILOR)?{eligibility:true}:{})}})));
  }
  @Post()
  create(@Req() req:AuthRequest,@Body() body:unknown) {
    permit(req.actor,...manager);
    const input=parse(memberInput,body);
    if(input.joinedAt) requireDateOrder(input.joinedAt,input.leftAt);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const member=await tx.member.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'CREATE','Member',member.id);
      return member;
    });
  }
  @Patch(':id')
  edit(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown) {
    permit(req.actor,...manager);
    const input=parse(memberInput.omit({administrativeStatus:true,activity:true}).partial(),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const where={chapterId_id:{chapterId:req.actor.chapterId,id:parse(uid,id)}};
      const current=ensureFound(await tx.member.findUnique({where}));
      const start=input.joinedAt===undefined?current.joinedAt:input.joinedAt;
      const end=input.leftAt===undefined?current.leftAt:input.leftAt;
      if(start)requireDateOrder(start,end);
      const result=await tx.member.update({where,data:input});
      await audit(tx,req.actor,'UPDATE','Member',result.id,{fields:Object.keys(input)});
      return result;
    },true);
  }
  @Post(':id/status')
  status(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown) {
    permit(req.actor,...manager);
    const input=parse(z.discriminatedUnion('dimension',[
      z.object({dimension:z.literal('activity'),value:z.enum(Activity),reason:text,effectiveFrom:civil}),
      z.object({dimension:z.literal('administrativeStatus'),value:text,reason:text,effectiveFrom:civil})
    ]),body);
    if(input.effectiveFrom>today())conflict('A mudança futura exige revisão na data de vigência.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const where={chapterId_id:{chapterId:req.actor.chapterId,id:parse(uid,id)}};
      const member=ensureFound(await tx.member.findUnique({where}));
      const latest=await tx.memberStatusHistory.findFirst({where:{memberId:member.id,dimension:input.dimension},orderBy:{effectiveFrom:'desc'}});
      if(latest&&latest.effectiveFrom>input.effectiveFrom)conflict('Existe mudança posterior registrada.');
      const previous=member[input.dimension];
      const result=await tx.member.update({where,data:input.dimension==='activity'?{activity:input.value}:{administrativeStatus:input.value}});
      await tx.memberStatusHistory.create({data:{chapterId:req.actor.chapterId,memberId:member.id,dimension:input.dimension,previous,next:input.value,reason:input.reason,effectiveFrom:input.effectiveFrom,actorId:req.actor.id}});
      await audit(tx,req.actor,'STATUS_CHANGE','Member',member.id,{dimension:input.dimension});
      return result;
    },true);
  }
  @Post(':id/eligibility')
  eligibility(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown) {
    permit(req.actor,Profile.TREASURER);
    const input=parse(z.object({status:z.enum(Eligibility),effectiveFrom:civil,effectiveTo:civil.optional(),reason:text}),body);
    requireDateOrder(input.effectiveFrom,input.effectiveTo);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const member=ensureFound(await tx.member.findUnique({where:{chapterId_id:{chapterId:req.actor.chapterId,id:parse(uid,id)}}}));
      const previous=await tx.memberEligibility.findMany({where:{memberId:member.id,AND:[{OR:[{effectiveTo:null},{effectiveTo:{gte:input.effectiveFrom}}]},...(input.effectiveTo?[{effectiveFrom:{lte:input.effectiveTo}}]:[])]}});
      if(previous.length>1||previous.some(p=>p.effectiveFrom>=input.effectiveFrom||p.effectiveTo!==null))conflict('Vigências de elegibilidade sobrepostas.');
      if(previous.length===1)await tx.memberEligibility.update({where:{id:previous[0].id},data:{effectiveTo:new Date(input.effectiveFrom.getTime()-86400000)}});
      const result=await tx.memberEligibility.create({data:{...input,chapterId:req.actor.chapterId,actorId:req.actor.id,memberId:member.id}});
      await audit(tx,req.actor,'ELIGIBILITY','Member',member.id,{status:input.status});
      return result;
    },true);
  }
}
export async function importMembers(db:Database,chapterId:string,actorId:string|null,body:unknown,commit?:string) {
  const data=parse(source,body);
  const normalized=normalize(data.membros);
  return db.scoped(chapterId,async tx=>{
    const identities=normalized.rows.map(r=>r.identidade_demolay);
    const existing=await tx.member.findMany({where:{identity:{in:identities}},select:{identity:true,name:true,uf:true,organization:true,administrativeStatus:true,sourceRole:true}});
    const old=new Map(existing.map(r=>[r.identity,r]));
    const fresh:SourceRow[]=[];
    let unchanged=0;
    const conflicts=[...normalized.errors];
    for(const row of normalized.rows) {
      const stored=old.get(row.identidade_demolay);
      if(!stored)fresh.push(row);
      else if(stored.name===row.nome_completo&&stored.uf===(row.uf??null)&&stored.organization===(row.organizacao??null)&&stored.administrativeStatus===(row.situacao_administrativa_origem??null)&&stored.sourceRole===(row.cargo_origem??null)) unchanged++;
      else conflicts.push({identity:row.identidade_demolay,reason:'Cadastro existente com dados divergentes.'});
    }
    const fingerprint=createHash('sha256').update(JSON.stringify({normalized,existing:existing.sort((a,b)=>(a.identity??'').localeCompare(b.identity??''))})).digest('hex');
    const summary={received:data.membros.length,unique:normalized.rows.length,duplicates:normalized.duplicates,unchanged,newMembers:fresh.length,conflicts,fingerprint};
    if(!commit)return summary;
    if(commit!==fingerprint)conflict('A prévia mudou. Revise novamente.');
    if(conflicts.length)conflict('Resolva os conflitos antes de importar.');
    if(fresh.length)await tx.member.createMany({data:fresh.map(r=>({chapterId,name:r.nome_completo,identity:r.identidade_demolay,uf:r.uf,organization:r.organizacao,administrativeStatus:r.situacao_administrativa_origem,sourceRole:r.cargo_origem,activity:Activity.UNKNOWN}))});
    await tx.auditLog.create({data:{chapterId,actorId,action:'IMPORT',entity:'Member',details:{fingerprint,created:fresh.length,unchanged}}});
    return {...summary,imported:fresh.length};
  },true);
}

@Controller('imports/members')
@UseGuards(SessionGuard)
class ImportController {
  constructor(@Inject(Database) private readonly db:Database){}
  private async evaluate(req:AuthRequest,body:unknown,commit?:string) {
    permit(req.actor,...manager);
    return importMembers(this.db,req.actor.chapterId,req.actor.id,body,commit);
  }
  @Post('preview') preview(@Req() req:AuthRequest,@Body() body:unknown){return this.evaluate(req,body);}
  @Post('commit') commit(@Req() req:AuthRequest,@Body() body:unknown){
    const input=parse(z.object({fingerprint:z.string().regex(/^[a-f0-9]{64}$/),data:source}),body);
    return this.evaluate(req,input.data,input.fingerprint);
  }
}
@Module({imports:[AuthModule],controllers:[MembersController,ImportController]})
export class MembersModule {}
