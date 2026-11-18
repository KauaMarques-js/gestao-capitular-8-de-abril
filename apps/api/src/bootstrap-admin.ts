import { config } from 'dotenv';
import { resolve } from 'node:path';
import { hash,argon2id } from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';
import { z } from 'zod';
config({path:resolve(process.cwd(),'../../.env'),quiet:true});
async function main(){
  const email=z.email().parse(process.env.INITIAL_ADMIN_EMAIL).toLowerCase();
  const password=z.string().min(12).max(128).parse(process.env.INITIAL_ADMIN_PASSWORD);
  const connectionString=process.env.MIGRATION_DATABASE_URL;
  if(!connectionString || new URL(connectionString).username!=='capitular_migrator') throw new Error('URL de migração necessária.');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString})});
  try{
    const passwordHash=await hash(password,{type:argon2id});
    await db.$transaction(async tx=>{
      const chapter=await tx.chapter.upsert({where:{number:954},update:{},create:{name:'8 de Abril',number:954,city:'Cuiabá'}});
      if(await tx.user.count({where:{chapterId:chapter.id,profiles:{has:'ADMIN'}}})) throw new Error('Já existe administração.');
      const user=await tx.user.create({data:{chapterId:chapter.id,email,passwordHash,profiles:['ADMIN']}});
      await tx.auditLog.create({data:{chapterId:chapter.id,actorId:user.id,entity:'User',entityId:user.id,action:'BOOTSTRAP_ADMIN'}});
    },{isolationLevel:'Serializable'});
    console.log('Administrador inicial criado.');
  }finally{await db.$disconnect();}
}
main().catch(()=>{console.error('Não foi possível criar administrador. Confira os campos, conexão e se já existe uma conta.');process.exitCode=1;});
