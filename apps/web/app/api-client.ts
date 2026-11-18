export type Actor = { id: string; chapterId: string; profiles: string[]; memberId: string | null };
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const fields = Array.isArray(result.fields) ? result.fields.map((f: {field: string;message: string}) => f.field + ': ' + f.message).join('; ') : '';
    throw new ApiError([result.message || 'Não foi possível concluir a solicitação.', fields].filter(Boolean).join(' '), response.status);
  }
  return result as T;
}
export const money = (value: string | number | null | undefined) => value == null ? '—' : Number(value).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
export const date = (value: string | null | undefined) => value ? value.slice(0,10).split('-').reverse().join('/') : '—';
export const now = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const labels: Record<string,string> = {
  ADMIN:'Administrador', TREASURER:'Tesoureiro', MASTER_COUNCILOR:'Mestre Conselheiro', SECRETARY:'Escrivão', ADVISOR:'Consultor', MEMBER:'Irmão',
  ACTIVE:'Ativo', INACTIVE:'Inativo', AWAY:'Afastado', UNKNOWN:'Não informado', YES:'Sim', NO:'Não', REVIEW:'A revisar',
  INCOME:'Entrada', EXPENSE:'Saída', TRANSFER:'Transferência', REVERSAL:'Estorno', CASH:'Dinheiro', BANK:'Banco', RESERVE:'Reserva', INVESTMENT:'Aplicação',
  OPEN:'Em aberto', OVERDUE:'Vencida', PARTIAL:'Parcial', PAID:'Paga', EXEMPT:'Isenta', CANCELLED:'Cancelado', PLANNED:'Planejado', CLOSED:'Encerrado',
  PRESENT:'Presente', ABSENT:'Ausente', JUSTIFIED:'Justificado', UNRECORDED:'Não registrado'
};
export const label = (value: string | null | undefined) => value == null ? '—' : labels[value] ?? value;
