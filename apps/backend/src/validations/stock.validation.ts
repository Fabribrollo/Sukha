import { z } from 'zod';
import { id, textoOpcional } from './comunes';

const diaIso = z.iso.date().optional();
const pagina = z.coerce.number().int().min(1).optional();
const q = z.string().max(80).optional();
export const FiltroStock = z.object({ ver: z.enum(['agotados', 'pocos']).optional(), q, pagina, producto: z.coerce.number().int().positive().optional(), ids: z.string().regex(/^\d+(,\d+){0,499}$/).transform((s) => s.split(',').map(Number)).optional() });
export const FiltroMovimientos = z.object({ desde: diaIso, hasta: diaIso, q, pagina, ver: z.enum(['local', 'online', 'llego', 'mano']).optional() });
export const NuevoIngreso = z.object({
  items: z
    .array(z.object({ varianteId: id, cantidad: z.number().int().min(1).max(9999) }))
    .min(1, 'agregá al menos una prenda')
    .max(300)
    .refine((l) => new Set(l.map((i) => i.varianteId)).size === l.length, 'hay una prenda repetida'),
  distribuidor: textoOpcional(120),
});
