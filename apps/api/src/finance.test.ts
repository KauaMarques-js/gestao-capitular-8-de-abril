import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeState } from './finance';
import { Prisma } from './generated/prisma/client';
const d=(n:string)=>new Prisma.Decimal(n);
test('pagamento parcial e estorno preservam o saldo exato',()=>{
  const base={amount:d('50'),dueDate:new Date('2026-11-10'),cancelled:false,adjustments:[]};
  const allocations=[{amount:d('20')},{amount:d('30')},{amount:d('-30')}];
  assert.equal(chargeState({...base,allocations}).balance,'30.00');
  assert.equal(chargeState({...base,allocations}).status,'PARTIAL');
});
