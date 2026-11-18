import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Inject, Injectable, Module, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomBytes, createHash } from 'node:crypto';
import { hash, verify, argon2id } from 'argon2';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { Database } from './database';
import { type AuthRequest, audit, parse, permit, uid, conflict } from './common';
import type { Prisma } from './generated/prisma/client';
import { Profile } from './generated/prisma/enums';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const cookieName = 'capitular_session';
const credentials = z.object({ email: z.email().transform(v => v.toLowerCase()), password: z.string().min(1).max(256), client: z.enum(['web','mobile']).default('web') }).strict();
const passwordSchema = z.string().min(12).max(128);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(Database) private readonly db: Database) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const bearer = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    const cookie = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    const token = bearer ?? cookie;
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException('Sessão necessária.');
    if (!bearer && !['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin !== (process.env.WEB_ORIGIN ?? 'http://localhost:3000')) {
      throw new ForbiddenException('Origem inválida.');
    }
    const session = await this.db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) throw new UnauthorizedException('Sessão expirada.');
    const {id,chapterId,profiles,memberId} = session.user;
    req.actor = { id, chapterId, profiles, memberId };
    req.sessionId = session.id;
    return true;
  }
}

@Controller('auth')
export class AuthController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Post('login')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const input = parse(credentials, body);
    if (input.client === 'web' && req.headers.origin !== (process.env.WEB_ORIGIN ?? 'http://localhost:3000')) throw new ForbiddenException('Origem inválida.');
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const valid = user ? await verify(user.passwordHash, input.password) : (await hash(input.password, {type: argon2id}), false);
    if (!user || !valid || !user.active) throw new UnauthorizedException('E-mail ou senha inválidos.');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await this.db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt } });
    if (input.client === 'web') res.cookie(cookieName, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', expires: expiresAt });
    return { profiles: user.profiles, expiresAt, ...(input.client === 'mobile' ? { token } : {}) };
  }
  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() req: AuthRequest) { return req.actor; }

  @Post('logout')
  @UseGuards(SessionGuard)
  async logout(@Req() req: AuthRequest, @Res({passthrough:true}) res: Response) {
    await this.db.session.update({ where: { id: req.sessionId }, data: { revokedAt: new Date() } });
    res.clearCookie(cookieName, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite:'strict', path:'/' });
    return { ok: true };
  }
}

@Controller('users')
@UseGuards(SessionGuard)
export class UsersController {
  constructor(@Inject(Database) private readonly db: Database) {}

  private async requireCurrentAdmin(tx: Prisma.TransactionClient, req: AuthRequest) {
    const session = await tx.session.findUnique({
      where: {
        id: req.sessionId,
        userId: req.actor.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { is: { chapterId: req.actor.chapterId, active: true, profiles: { has: Profile.ADMIN } } },
      },
      select: { id: true },
    });
    if (!session) throw new UnauthorizedException('Sessão administrativa expirada.');
  }

  @Get()
  list(@Req() req: AuthRequest) {
    permit(req.actor, Profile.ADMIN);
    return this.db.user.findMany({ where:{chapterId:req.actor.chapterId}, select:{id:true,email:true,profiles:true,active:true,memberId:true} });
  }
  @Post()
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    permit(req.actor, Profile.ADMIN);
    const input = parse(z.object({email:z.email().transform(v=>v.toLowerCase()),password:passwordSchema,profiles:z.array(z.enum(Profile)).min(1).transform(v=>[...new Set(v)]),memberId:uid.optional()}).strict(),body);
    if (input.profiles.includes(Profile.MEMBER) && !input.memberId) throw new ForbiddenException('Vincule o irmão à conta.');
    const passwordHash = await hash(input.password,{type:argon2id});
    return this.db.scoped(req.actor.chapterId, async tx=>{
      await this.requireCurrentAdmin(tx, req);
      if (input.memberId && !await tx.member.findUnique({where:{chapterId_id:{chapterId:req.actor.chapterId,id:input.memberId}}})) throw new ForbiddenException('Membro indisponível.');
      if (await tx.user.findUnique({where:{email:input.email}})) conflict('E-mail já cadastrado.');
      const user=await tx.user.create({data:{chapterId:req.actor.chapterId,email:input.email,passwordHash,profiles:input.profiles,memberId:input.memberId},select:{id:true,email:true,profiles:true,active:true}});
      await audit(tx,req.actor,'CREATE','User',user.id);
      return user;
    },true);
  }
  @Post('access')
  async change(@Req() req: AuthRequest,@Body() body:unknown) {
    permit(req.actor,Profile.ADMIN);
    const {id,active,profiles}=parse(z.object({id:uid,active:z.boolean(),profiles:z.array(z.enum(Profile)).min(1).transform(v=>[...new Set(v)])}).strict(),body);
    if (id===req.actor.id && (!active || !profiles.includes(Profile.ADMIN))) conflict('Não remova seu próprio acesso administrativo.');
    return this.db.scoped(req.actor.chapterId,async tx=>{
      await this.requireCurrentAdmin(tx, req);
      const existing=await tx.user.findUnique({where:{chapterId_id:{chapterId:req.actor.chapterId,id}}});
      if (!existing) throw new ForbiddenException('Conta indisponível.');
      if(profiles.includes(Profile.MEMBER)&&!existing.memberId) conflict('Vincule um membro antes de atribuir este perfil.');
      const user=await tx.user.update({where:{id},data:{active,profiles},select:{id:true,email:true,active:true,profiles:true}});
      await tx.session.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});
      await audit(tx,req.actor,'ACCESS_CHANGE','User',id,{active,profiles});
      return user;
    },true);
  }
}
@Module({controllers:[AuthController,UsersController],providers:[SessionGuard],exports:[SessionGuard]})
export class AuthModule {}
