import { BadRequestException, ForbiddenException, UnprocessableEntityException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from './generated/prisma/client';
import { Profile } from './generated/prisma/enums';
import type { Request } from 'express';

export type Actor = { id: string; chapterId: string; profiles: Profile[]; memberId: string | null };
export type AuthRequest = Request & { actor: Actor; sessionId: string };
export function permit(actor: Actor, ...profiles: Profile[]) {
  if (!profiles.some(profile => actor.profiles.includes(profile))) throw new ForbiddenException('Permissão insuficiente.');
}
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UnprocessableEntityException({
    message: 'Verifique os campos informados.',
    fields: result.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
  });
  return result.data;
}
export const uid = z.uuid();
export const text = z.string().trim().min(1).max(300);
export const optionalText = z.string().trim().max(300).optional().nullable();
export const civil = z.iso.date().transform(value => new Date(value + 'T00:00:00.000Z'));
export const positiveMoney = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).transform(value => new Prisma.Decimal(value)).refine(value => value.gt(0), 'O valor deve ser positivo.');
export const signedMoney = z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/).transform(value => new Prisma.Decimal(value));
export const today = () => new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Cuiaba', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) + 'T00:00:00.000Z');
export function requireDateOrder(start: Date, end?: Date | null) {
  if (end && end < start) throw new BadRequestException('A data final antecede a inicial.');
}
export async function audit(tx: Prisma.TransactionClient, actor: Actor, action: string, entity: string, entityId?: string, details?: Prisma.InputJsonValue) {
  await tx.auditLog.create({ data: { chapterId: actor.chapterId, actorId: actor.id, action, entity, entityId, details } });
}
export function ensureFound<T>(value: T | null | undefined): T {
  if (value == null) throw new UnprocessableEntityException('Registro não encontrado ou indisponível.');
  return value;
}
export function conflict(message: string): never { throw new ConflictException(message); }
