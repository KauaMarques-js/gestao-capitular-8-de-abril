import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module, Catch, ExceptionFilter, ArgumentsHost, HttpException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import helmet from 'helmet';
import type { Request, Response, NextFunction } from 'express';
import { DatabaseModule } from './database';
import { AuthModule } from './auth';
import { MembersModule } from './members';
import { ChapterModule } from './chapter';
import { FinanceModule } from './finance';
import { Prisma } from './generated/prisma/client';

@Catch()
class SafeErrors implements ExceptionFilter {
  catch(error:unknown,host:ArgumentsHost) {
    const res=host.switchToHttp().getResponse();
    if(error instanceof HttpException) return res.status(error.getStatus()).json(typeof error.getResponse()==='string'?{message:error.getResponse()}:error.getResponse());
    if(error instanceof Prisma.PrismaClientKnownRequestError){
      if(['P2002','P2034'].includes(error.code)) return res.status(409).json({message:'Conflito de registro. Atualize e tente novamente.'});
      if(['P2003','P2025'].includes(error.code)) return res.status(422).json({message:'Vínculo indisponível.'});
    }
    console.error('Falha interna de API',error instanceof Error?error.name:'UnknownError');
    return res.status(500).json({message:'Não foi possível concluir a operação.'});
  }
}
@Module({
  imports:[DatabaseModule,ThrottlerModule.forRoot([{ttl:60000,limit:150}]),AuthModule,MembersModule,ChapterModule,FinanceModule],
  providers:[{provide:APP_GUARD,useClass:ThrottlerGuard}]
})
class AppModule {}
async function bootstrap(){
  const app=await NestFactory.create(AppModule,{logger:['log','warn','error']});
  app.use(helmet());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableCors({origin:process.env.WEB_ORIGIN??'http://localhost:3000',credentials:true});
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new SafeErrors());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT??3001),process.env.API_HOST??'127.0.0.1');
}
bootstrap().catch(e=>{console.error('Falha na inicialização',e instanceof Error?e.name:'UnknownError');process.exitCode=1;});
