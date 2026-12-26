// Períodos de las listas y los reportes: Hoy | Ayer | 7d | 1m | 1a | Todo, o dos fechas elegidas. Días de Argentina (UTC−3).
export const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7d', '7d'], ['1m', '1m'], ['1a', '1a'], ['todo', 'Todo']] as const;
export type Periodo = (typeof PERIODOS)[number][0] | 'fechas';

const DIA = 86_400_000;
const ES_DIA = /^\d{4}-\d{2}-\d{2}$/;
export const diaIso = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
export const verDia = (d: string) => d.split('-').reverse().join('/');

// 1m es desde el primer día del mes y 1a desde el primero de enero, como en el diseño.
export function periodoDe(q: URLSearchParams, porDefecto: Periodo, ahora = Date.now()) {
  const hoy = diaIso(ahora);
  const [a, b] = [q.get('desde') ?? '', q.get('hasta') ?? ''];
  if (ES_DIA.test(a) && ES_DIA.test(b)) return { periodo: 'fechas' as Periodo, desde: a < b ? a : b, hasta: a < b ? b : a };
  const pedido = q.get('periodo');
  const periodo = PERIODOS.some(([p]) => p === pedido) ? (pedido as Periodo) : porDefecto;
  const ayer = diaIso(ahora - DIA);
  const desde = { hoy, ayer, '7d': diaIso(ahora - 6 * DIA), '1m': `${hoy.slice(0, 8)}01`, '1a': `${hoy.slice(0, 5)}01-01`, todo: '', fechas: hoy }[periodo];
  return { periodo, desde, hasta: periodo === 'todo' ? '' : periodo === 'ayer' ? ayer : hoy };
}
