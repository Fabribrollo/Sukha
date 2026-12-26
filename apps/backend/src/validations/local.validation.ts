import { z } from 'zod';
import { centavos, fechaIso, id, texto, textoOpcional } from './comunes';

const porcentaje = z.number().int().min(0).max(100).default(0);

export const NuevaVentaLocal = z.object({
  claveIdempotencia: z.uuid(),
  items: z
    .array(z.object({ varianteId: id, cantidad: z.number().int().min(1).max(100), descuentoPorcentaje: porcentaje }))
    .min(1, 'agregá al menos una prenda')
    .max(50)
    .refine((l) => new Set(l.map((i) => i.varianteId)).size === l.length, 'hay una prenda repetida'),
  // Sobre toda la venta, después de restar el de cada prenda.
  descuentoPorcentaje: porcentaje,
  // Montos netos: el vuelto lo calcula la pantalla y no se guarda. Vacío solo si el total es cero.
  pagos: z.array(z.object({ medioId: id, montoCentavos: centavos.positive(), referencia: textoOpcional(80) })).max(5),
  nombreCliente: textoOpcional(100),
  telefonoCliente: textoOpcional(40),
  // Solo para las ventas anotadas en la libreta: cuándo fue de verdad.
  fecha: fechaIso.optional(),
});
export const AnulacionLocal = z.object({ motivo: texto(200) });
export const AperturaCaja = z.object({ aperturaCentavos: centavos });
export const NuevoMovimientoCaja = z.object({ tipo: z.enum(['ingreso', 'egreso']), montoCentavos: centavos.positive(), concepto: texto(120) });
export const CierreCaja = z.object({ contadoCentavos: centavos, dejadoCentavos: centavos.optional(), nota: textoOpcional(300) });
// Días de Argentina, los dos incluidos.
const diaIso = z.iso.date().optional();
export const FiltroVentas = z.object({ pagina: z.coerce.number().int().min(1).optional(), desde: diaIso, hasta: diaIso, q: z.string().max(80).optional() });
