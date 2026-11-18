import { Body, Controller, Get, Inject, Module, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthModule, SessionGuard } from './auth';
import { Database } from './database';
import { type AuthRequest, audit, civil, conflict, ensureFound, optionalText, parse, permit, positiveMoney, requireDateOrder, text, today, uid } from './common';
import { Activity, AttendanceStatus, EventStatus, Profile } from './generated/prisma/enums';
const managers=[Profile.MASTER_COUNCILOR,Profile.SECRETARY] as const;
const readers=[...managers,Profile.TREASURER,Profile.ADVISOR] as const;
const meetingSummary=z.string().trim().max(5000);

@Controller()
@UseGuards(SessionGuard)
class ChapterController {
  constructor(@Inject(Database) private readonly db:Database){}
  @Get('terms') terms(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.term.findMany({orderBy:{startsAt:'desc'}}));
  }
  @Post('terms') term(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.MASTER_COUNCILOR);
    const input=parse(z.object({ordinal:text,startsAt:civil,endsAt:civil.optional()}),body);
    requireDateOrder(input.startsAt,input.endsAt);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const item=await tx.term.create({data:{chapterId:req.actor.chapterId,...input}});
      await audit(tx,req.actor,'CREATE','Term',item.id);
      return item;
    });
  }
  @Post('terms/:id/transition')
  transition(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,Profile.MASTER_COUNCILOR);
    const input=parse(z.object({ordinal:text,startsAt:civil}),body);
    const termId=parse(uid,id);
    if(input.startsAt>today())conflict('Faça a passagem na data de início da nova gestão ou depois.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const previous=ensureFound(await tx.term.findUnique({where:{id:termId}}));
      if(previous.closed||input.startsAt<=previous.startsAt)conflict('A nova gestão deve começar depois do início da gestão aberta.');
      if(await tx.term.findFirst({where:{id:{not:termId},OR:[{endsAt:null},{endsAt:{gte:input.startsAt}}]}}))
        conflict('Já existe outra gestão nesse período.');
      const cutoff=input.startsAt;
      const dependent=await Promise.all([
        tx.ledgerTransaction.findFirst({where:{termId,effectiveDate:{gte:cutoff}},select:{id:true}}),
        tx.charge.findFirst({where:{termId,competence:{gte:cutoff}},select:{id:true}}),
        tx.meeting.findFirst({where:{termId,date:{gte:cutoff}},select:{id:true}}),
        tx.event.findFirst({where:{termId,OR:[{startsAt:{gte:cutoff}},{endsAt:{gte:cutoff}}]},select:{id:true}}),
        tx.roleAssignment.findFirst({where:{termId,startsAt:{gte:cutoff}},select:{id:true}})
      ]);
      if(dependent.some(Boolean))conflict('A gestão anterior tem registros a partir dessa data. Revise-os antes de fazer a passagem.');
      const dayBefore=new Date(+cutoff-86400000);
      const endsAt=previous.endsAt&&previous.endsAt<dayBefore?previous.endsAt:dayBefore;
      await tx.roleAssignment.updateMany({where:{termId,OR:[{endsAt:null},{endsAt:{gt:endsAt}}]},data:{endsAt}});
      await tx.term.update({where:{id:termId},data:{closed:true,endsAt}});
      const next=await tx.term.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'TRANSITION','Term',next.id,{previousTermId:termId});
      return next;
    },true);
  }
  @Get('roles') roles(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.chapterRole.findMany({orderBy:{name:'asc'}}));
  }
  @Post('roles') role(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,...managers);
    const input=parse(z.object({name:text,exclusive:z.boolean()}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const item=await tx.chapterRole.create({data:{chapterId:req.actor.chapterId,...input}});
      await audit(tx,req.actor,'CREATE','ChapterRole',item.id);
      return item;
    });
  }
  @Get('role-assignments') assignments(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.roleAssignment.findMany({include:{role:true,member:{select:{id:true,name:true}},term:true},orderBy:{startsAt:'desc'}}));
  }
  @Post('role-assignments') assign(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,...managers);
    const input=parse(z.object({roleId:uid,memberId:uid,termId:uid,startsAt:civil,endsAt:civil.optional()}),body);
    requireDateOrder(input.startsAt,input.endsAt);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const role=ensureFound(await tx.chapterRole.findUnique({where:{id:input.roleId}}));
      const term=ensureFound(await tx.term.findUnique({where:{id:input.termId}}));
      ensureFound(await tx.member.findUnique({where:{id:input.memberId}}));
      if(!role.active||term.closed||input.startsAt<term.startsAt||(term.endsAt&&(!input.endsAt||input.endsAt>term.endsAt)))conflict('Vigência incompatível com a gestão.');
      if(role.exclusive&&await tx.roleAssignment.findFirst({where:{roleId:role.id,AND:[{OR:[{endsAt:null},{endsAt:{gte:input.startsAt}}]},...(input.endsAt?[{startsAt:{lte:input.endsAt}}]:[])]}}))conflict('Cargo já ocupado neste intervalo.');
      const item=await tx.roleAssignment.create({data:{...input,chapterId:req.actor.chapterId,actorId:req.actor.id}});
      await audit(tx,req.actor,'ASSIGN','RoleAssignment',item.id);
      return item;
    },true);
  }
  @Post('role-assignments/:id/end') end(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,...managers);
    const input=parse(z.object({endsAt:civil,reason:text}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const item=ensureFound(await tx.roleAssignment.findUnique({where:{id:parse(uid,id)},include:{term:true}}));
      requireDateOrder(item.startsAt,input.endsAt);
      if((item.endsAt&&input.endsAt>item.endsAt)||(item.term.endsAt&&input.endsAt>item.term.endsAt))conflict('Não é possível prolongar o mandato nesta operação.');
      const result=await tx.roleAssignment.update({where:{id:item.id},data:{endsAt:input.endsAt}});
      await audit(tx,req.actor,'END','RoleAssignment',item.id,{reason:input.reason});
      return result;
    },true);
  }
  @Get('meetings') meetings(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.meeting.findMany({orderBy:{date:'desc'}}));
  }
  @Post('meetings') meeting(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,...managers);
    const input=parse(z.object({termId:uid,date:civil,category:text,summary:meetingSummary.optional()}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const term=ensureFound(await tx.term.findUnique({where:{id:input.termId}}));
      if(term.closed||input.date<term.startsAt||(term.endsAt&&input.date>term.endsAt))conflict('Data fora da gestão.');
      const item=await tx.meeting.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'CREATE','Meeting',item.id);
      return item;
    });
  }
  @Put('meetings/:id/summary')
  async saveSummary(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,...managers);
    const {summary}=parse(z.object({summary:meetingSummary}),body);
    const meetingId=parse(uid,id);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const meeting=ensureFound(await tx.meeting.findUnique({where:{id:meetingId},include:{term:true}}));
      if(meeting.term.closed)conflict('Gestão encerrada.');
      const result=await tx.meeting.update({where:{id:meetingId},data:{summary:summary||null}});
      await audit(tx,req.actor,'UPDATE_SUMMARY','Meeting',meetingId);
      return result;
    },true);
  }
  @Get('meetings/:id/attendance') attendance(@Req() req:AuthRequest,@Param('id') id:string){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const meeting=ensureFound(await tx.meeting.findUnique({where:{id:parse(uid,id)}}));
      const members=await tx.member.findMany({where:{activity:{notIn:[Activity.INACTIVE,Activity.AWAY]},AND:[{OR:[{joinedAt:null},{joinedAt:{lte:meeting.date}}]},{OR:[{leftAt:null},{leftAt:{gte:meeting.date}}]}]},select:{id:true,name:true},orderBy:{name:'asc'}});
      const attendance=await tx.attendance.findMany({where:{meetingId:meeting.id},include:{member:{select:{id:true,name:true}}}});
      return {meeting,members,attendance};
    });
  }
  @Put('meetings/:id/attendance') saveAttendance(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,...managers);
    const rows=parse(z.array(z.object({memberId:uid,status:z.enum(AttendanceStatus),reason:optionalText})).max(500),body);
    if(new Set(rows.map(r=>r.memberId)).size!==rows.length)conflict('Membro duplicado.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const meeting=ensureFound(await tx.meeting.findUnique({where:{id:parse(uid,id)},include:{term:true}}));
      if(meeting.term.closed)conflict('Gestão encerrada.');
      for(const row of rows){
        const member=ensureFound(await tx.member.findUnique({where:{id:row.memberId}}));
        const where={chapterId_meetingId_memberId:{chapterId:req.actor.chapterId,meetingId:meeting.id,memberId:row.memberId}};
        const old=await tx.attendance.findUnique({where});
        if(!old&&((member.joinedAt&&member.joinedAt>meeting.date)||(member.leftAt&&member.leftAt<meeting.date)))conflict('Membro fora da vigência.');
        if(old?.status===row.status&&(old.reason??null)===(row.reason??null))continue;
        const item=await tx.attendance.upsert({where,create:{...row,meetingId:meeting.id,chapterId:req.actor.chapterId,actorId:req.actor.id},update:{status:row.status,reason:row.reason??null,actorId:req.actor.id}});
        await audit(tx,req.actor,'ATTENDANCE','Attendance',item.id,{previous:old?.status??null,next:row.status});
      }
      return {ok:true};
    },true);
  }
  @Get('members/:id/frequency') frequency(@Req() req:AuthRequest,@Param('id') id:string){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const member=ensureFound(await tx.member.findUnique({where:{id:parse(uid,id)}}));
      const items=await tx.attendance.findMany({where:{memberId:member.id,status:{not:AttendanceStatus.UNRECORDED},meeting:{date:{...(member.joinedAt?{gte:member.joinedAt}:{}),...(member.leftAt?{lte:member.leftAt}:{})}}}});
      const present=items.filter(x=>x.status===AttendanceStatus.PRESENT).length;
      return {present,total:items.length,percent:items.length?present/items.length*100:null};
    });
  }
  @Get('events') events(@Req() req:AuthRequest){
    permit(req.actor,...readers);
    return this.db.scoped(req.actor.chapterId,tx=>tx.event.findMany({orderBy:{startsAt:'desc'}}));
  }
  @Post('events') event(@Req() req:AuthRequest,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER,Profile.MASTER_COUNCILOR);
    const input=parse(z.object({termId:uid,name:text,objective:optionalText,startsAt:civil,endsAt:civil.optional(),revenueTarget:positiveMoney.optional()}),body);
    if(input.revenueTarget&&!req.actor.profiles.includes(Profile.TREASURER))permit(req.actor,Profile.TREASURER);
    requireDateOrder(input.startsAt,input.endsAt);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const term=ensureFound(await tx.term.findUnique({where:{id:input.termId}}));
      if(term.closed)conflict('Gestão encerrada.');
      const item=await tx.event.create({data:{...input,chapterId:req.actor.chapterId}});
      await audit(tx,req.actor,'CREATE','Event',item.id);
      return item;
    });
  }
  @Post('events/:id/status') eventStatus(@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){
    permit(req.actor,Profile.TREASURER,Profile.MASTER_COUNCILOR);
    const input=parse(z.object({status:z.enum([EventStatus.PLANNED,EventStatus.ACTIVE,EventStatus.CANCELLED]),reason:text}),body);
    return this.db.scoped(req.actor.chapterId,async tx=>{
      const event=ensureFound(await tx.event.findUnique({where:{id:parse(uid,id)}}));
      if(event.status===EventStatus.CLOSED||event.status===EventStatus.CANCELLED)conflict('Evento encerrado ou cancelado.');
      if(input.status===EventStatus.CANCELLED&&(await tx.ledgerTransaction.count({where:{eventId:event.id}})||await tx.charge.count({where:{eventId:event.id}})))conflict('Revise os registros financeiros antes de cancelar.');
      const item=await tx.event.update({where:{id:event.id},data:{status:input.status}});
      await audit(tx,req.actor,'STATUS','Event',event.id,{reason:input.reason,status:input.status});
      return item;
    },true);
  }
}
@Module({imports:[AuthModule],controllers:[ChapterController]})
export class ChapterModule {}
