import type { z } from 'zod';
import { ErrorApp, esDuplicado, noEncontrado, violaCheck } from '../utils/errores';
import { AHORA_SQL, ahora, rango } from '../utils/http';
import type { CierreCaja, NuevaVentaLocal, NuevoMovimientoCaja } from '../validations/local.validation';
import { precioVigenteSql } from './promociones.service';

// Cobro del local: ventas en el mostrador y caja. Usa el mismo stock y el mismo precio vigente (con oferta o liquidación) que
// la web; los cupones y los 2x1 son solo de la web.

const numero = (id: number) => String(id).padStart(4, '0');
const pesos = (c: number) => `$ ${(c / 100).toLocaleString('es-AR')}`;
const SIN_CAJA = 'Primero hay que abrir la caja.';

// Se vende todo lo que no esté archivado, aunque sea solo del local, un borrador sin fotos o de una categoría oculta.
const VENDIBLE = "v.activa = 1 AND p.estado <> 'oculto'";
const prendas = (filtro: string, extra = '') =>
  `SELECT v.id, p.nombre, t.nombre AS talle, c.nombre AS color, v.sku, v.stock, ${precioVigenteSql('p')} AS precio_centavos${extra}
     FROM variante v
     JOIN producto p ON p.id = v.producto_id
     LEFT JOIN talle t ON t.id = v.talle_id
     LEFT JOIN color c ON c.id = v.color_id
    WHERE ${VENDIBLE} AND ${filtro}`;

// ───────────── Caja ─────────────

// Efectivo que tiene que haber: apertura + ventas en efectivo + ingresos − egresos. `k` = alias de `caja`.
const ESPERADO = `(k.apertura_centavos
  + coalesce((SELECT sum(g.monto_centavos) FROM venta_local_pago g JOIN venta_local w ON w.id = g.venta_id JOIN medio_pago_local m ON m.id = g.medio_id
               WHERE w.caja_id = k.id AND w.estado = 'completada' AND m.es_efectivo = 1), 0)
  + coalesce((SELECT sum(CASE tipo WHEN 'ingreso' THEN monto_centavos ELSE -monto_centavos END) FROM movimiento_caja WHERE caja_id = k.id), 0))`;

// La caja abierta con lo que lleva, o null si está cerrada.
export async function verCaja(d1: D1Database) {
  const caja = await d1
    .prepare(`SELECT k.id, k.abierta_en, a.nombre AS abierta_por, k.apertura_centavos, ${ESPERADO} AS esperado_centavos FROM caja k JOIN admin a ON a.id = k.abierta_por WHERE k.abierta = 1`)
    .first<{ id: number }>();
  if (!caja) return null;
  const [medios, movimientos, vendido] = await d1.batch([
    d1
      .prepare(
        `SELECT m.nombre, sum(g.monto_centavos) AS monto_centavos, count(DISTINCT w.id) AS ventas
           FROM venta_local_pago g JOIN venta_local w ON w.id = g.venta_id JOIN medio_pago_local m ON m.id = g.medio_id
          WHERE w.caja_id = ? AND w.estado = 'completada' GROUP BY m.id ORDER BY m.orden`,
      )
      .bind(caja.id),
    // Todo lo que movió el efectivo: lo que entró o salió a mano y las ventas pagadas (enteras o en parte) en efectivo.
    d1
      .prepare(
        `SELECT x.id AS id, x.tipo AS tipo, x.monto_centavos AS monto_centavos, x.concepto AS concepto, x.creado_en AS creado_en, a.nombre AS admin FROM movimiento_caja x JOIN admin a ON a.id = x.admin_id WHERE x.caja_id = ?1
         UNION ALL
         SELECT w.id, 'venta', sum(g.monto_centavos), printf('Venta %04d', w.id), w.creado_en, a.nombre
           FROM venta_local w JOIN venta_local_pago g ON g.venta_id = w.id JOIN medio_pago_local m ON m.id = g.medio_id JOIN admin a ON a.id = w.admin_id
          WHERE w.caja_id = ?1 AND w.estado = 'completada' AND m.es_efectivo = 1 GROUP BY w.id
         ORDER BY creado_en DESC`,
      )
      .bind(caja.id),
    d1.prepare("SELECT count(*) AS ventas, coalesce(sum(total_centavos), 0) AS vendido_centavos FROM venta_local WHERE caja_id = ? AND estado = 'completada'").bind(caja.id),
  ]);
  return { ...caja, ...(vendido.results[0] as { ventas: number; vendido_centavos: number }), medios: medios.results, movimientos: movimientos.results };
}

// Lo que quedó en el cajón en el último cierre, para proponerlo al abrir.
export const dejadoEnCaja = (d1: D1Database) => d1.prepare('SELECT dejado_centavos, cerrada_en FROM caja WHERE abierta = 0 ORDER BY id DESC LIMIT 1').first();

export async function listarCierres(d1: D1Database, desde?: string, hasta?: string) {
  const { results } = await d1
    .prepare(
      `SELECT k.id, k.abierta_en, k.cerrada_en, k.apertura_centavos, k.esperado_centavos, k.contado_centavos, k.contado_centavos - k.esperado_centavos AS diferencia_centavos, k.dejado_centavos, k.nota, a.nombre AS cerro,
              (SELECT coalesce(sum(total_centavos), 0) FROM venta_local WHERE caja_id = k.id AND estado = 'completada') AS vendido_centavos
         FROM caja k JOIN admin a ON a.id = k.cerrada_por WHERE k.abierta = 0 AND k.cerrada_en >= ? AND k.cerrada_en < ? ORDER BY k.id DESC LIMIT 1000`,
    )
    .bind(...rango(desde, hasta))
    .all();
  return results;
}

export async function abrirCaja(d1: D1Database, adminId: number, aperturaCentavos: number) {
  try {
    await d1.prepare('INSERT INTO caja (abierta_por, apertura_centavos) VALUES (?, ?)').bind(adminId, aperturaCentavos).run();
  } catch (e) {
    if (esDuplicado(e)) throw new ErrorApp(409, 'Ya hay una caja abierta.');
    throw e;
  }
  return verCaja(d1);
}

export async function moverCaja(d1: D1Database, adminId: number, m: z.infer<typeof NuevoMovimientoCaja>) {
  const r = await d1
    .prepare('INSERT INTO movimiento_caja (caja_id, admin_id, tipo, monto_centavos, concepto) SELECT id, ?, ?, ?, ? FROM caja WHERE abierta = 1')
    .bind(adminId, m.tipo, m.montoCentavos, m.concepto)
    .run();
  if (!r.meta.changes) throw new ErrorApp(409, SIN_CAJA);
  return verCaja(d1);
}

// Lo esperado se calcula en la misma sentencia que cierra: una venta que entra en ese momento queda contada o rechazada.
export async function cerrarCaja(d1: D1Database, adminId: number, d: z.infer<typeof CierreCaja>) {
  const fila = await d1
    .prepare(
      `UPDATE caja AS k SET abierta = 0, cerrada_por = ?, cerrada_en = ${AHORA_SQL}, contado_centavos = ?, nota = ?, dejado_centavos = ?, esperado_centavos = ${ESPERADO}
        WHERE k.abierta = 1
        RETURNING id, apertura_centavos, esperado_centavos, contado_centavos, contado_centavos - esperado_centavos AS diferencia_centavos, cerrada_en`,
    )
    .bind(adminId, d.contadoCentavos, d.nota, d.dejadoCentavos ?? null)
    .first();
  if (!fila) throw new ErrorApp(409, 'La caja ya está cerrada.');
  return fila;
}

// ───────────── Ventas ─────────────

// Todo lo que necesita la pantalla de cobro, en un solo pedido: después busca y suma en el navegador.
export async function datosDeCobro(d1: D1Database) {
  const [lista, medios] = await d1.batch([
    d1.prepare(
      `${prendas('1', `, p.id AS producto_id, (SELECT nombre FROM marca WHERE id = p.marca_id) AS marca, (SELECT nombre FROM categoria WHERE id = p.categoria_id) AS categoria,
        (SELECT clave FROM imagen WHERE producto_id = p.id ORDER BY orden, id LIMIT 1) AS foto`)} ORDER BY p.nombre, p.id, t.orden, c.nombre`,
    ),
    d1.prepare('SELECT id, nombre, es_efectivo FROM medio_pago_local WHERE activo = 1 ORDER BY orden, id'),
  ]);
  return { prendas: lista.results, medios: medios.results, caja: await verCaja(d1) };
}

type Prenda = { id: number; nombre: string; talle: string | null; color: string | null; sku: string; stock: number; precio_centavos: number; costo: number | null };

export async function vender(d1: D1Database, adminId: number, d: z.infer<typeof NuevaVentaLocal>) {
  const repetida = () => d1.prepare('SELECT id FROM venta_local WHERE clave_idempotencia = ?').bind(d.claveIdempotencia).first<{ id: number }>();
  const previa = await repetida();
  if (previa) return verVenta(d1, previa.id);
  if (d.fecha && d.fecha > ahora()) throw new ErrorApp(400, 'La fecha de la venta no puede ser futura.');

  const [filas, caja] = await d1.batch([
    d1.prepare(prendas(`v.id IN (${d.items.map(() => '?').join(', ')})`, ', p.precio_costo_centavos AS costo')).bind(...d.items.map((i) => i.varianteId)),
    d1.prepare('SELECT id FROM caja WHERE abierta = 1'),
  ]);
  if (!caja.results.length) throw new ErrorApp(409, SIN_CAJA);
  const porId = new Map((filas.results as Prenda[]).map((p) => [p.id, p]));
  const lineas = d.items.map(({ varianteId, cantidad, descuentoPorcentaje }) => {
    const p = porId.get(varianteId);
    if (!p) throw new ErrorApp(409, 'Una de las prendas ya no está a la venta.');
    if (p.stock < cantidad) throw new ErrorApp(409, `No hay stock de ${[p.nombre, p.talle, p.color].filter(Boolean).join(' · ')}: quedan ${p.stock}.`);
    const bruto = p.precio_centavos * cantidad;
    const descuento = Math.round((bruto * descuentoPorcentaje) / 100);
    return { ...p, cantidad, porcentaje: descuentoPorcentaje, descuento, neto: bruto - descuento };
  });

  const subtotal = lineas.reduce((s, l) => s + l.neto, 0);
  const descuento = Math.round((subtotal * d.descuentoPorcentaje) / 100);
  const total = subtotal - descuento;
  // Si un precio cambió mientras se armaba la venta, los pagos no cierran y se avisa en vez de cobrar de más o de menos.
  const pagado = d.pagos.reduce((s, p) => s + p.montoCentavos, 0);
  if (pagado !== total) throw new ErrorApp(409, `Los pagos suman ${pesos(pagado)} y el total es ${pesos(total)}.`);

  const VENTA = '(SELECT id FROM venta_local WHERE clave_idempotencia = ?)';
  const clave = d.claveIdempotencia;
  try {
    // Todo o nada. Si la caja se cerró recién, no se inserta la venta y los ítems fallan por no tener a cuál pertenecer.
    await d1.batch([
      d1
        .prepare(
          `INSERT INTO venta_local (clave_idempotencia, caja_id, admin_id, nombre_cliente, telefono_cliente, subtotal_centavos, descuento_porcentaje, descuento_centavos, total_centavos, fecha)
           SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ? FROM caja WHERE abierta = 1`,
        )
        .bind(clave, adminId, d.nombreCliente, d.telefonoCliente, subtotal, d.descuentoPorcentaje, descuento, total, d.fecha ?? ahora()),
      ...lineas.flatMap((l) => [
        d1
          .prepare(
            `INSERT INTO venta_local_item (venta_id, variante_id, nombre_producto, talle, color, sku, precio_unitario_centavos, costo_unitario_centavos, cantidad, descuento_porcentaje, descuento_centavos)
             VALUES (${VENTA}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(clave, l.id, l.nombre, l.talle, l.color, l.sku, l.precio_centavos, l.costo, l.cantidad, l.porcentaje, l.descuento),
        d1.prepare(`UPDATE variante SET stock = stock - ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).bind(l.cantidad, l.id),
        d1
          .prepare(`INSERT INTO movimiento_stock (venta_local_id, variante_id, admin_id, tipo, cantidad) VALUES (${VENTA}, ?, ?, 'venta_local', ?)`)
          .bind(clave, l.id, adminId, -l.cantidad),
      ]),
      ...d.pagos.map((p) =>
        d1.prepare(`INSERT INTO venta_local_pago (venta_id, medio_id, monto_centavos, referencia) VALUES (${VENTA}, ?, ?, ?)`).bind(clave, p.medioId, p.montoCentavos, p.referencia),
      ),
    ]);
  } catch (e) {
    // Dos envíos iguales a la vez: el segundo devuelve la venta del primero.
    const ganadora = esDuplicado(e) ? await repetida() : null;
    if (ganadora) return verVenta(d1, ganadora.id);
    if (violaCheck(e, 'stock')) throw new ErrorApp(409, 'Una de las prendas se vendió recién y no alcanza el stock.');
    if (`${e}`.includes('NOT NULL')) throw new ErrorApp(409, SIN_CAJA);
    if (`${e}`.includes('FOREIGN KEY')) throw new ErrorApp(400, 'El medio de pago no existe.');
    throw e;
  }
  return verVenta(d1, (await repetida())!.id);
}

export async function verVenta(d1: D1Database, id: number) {
  const [venta, items, pagos] = await d1.batch([
    d1
      .prepare(
        `SELECT w.id, w.caja_id, w.nombre_cliente, w.telefono_cliente, w.subtotal_centavos, w.descuento_porcentaje, w.descuento_centavos, w.total_centavos,
                w.estado, w.anulada_en, w.motivo_anulacion, w.fecha, w.creado_en, a.nombre AS vendio, k.abierta AS se_puede_anular
           FROM venta_local w JOIN admin a ON a.id = w.admin_id JOIN caja k ON k.id = w.caja_id WHERE w.id = ?`,
      )
      .bind(id),
    d1
      .prepare(
        `SELECT i.variante_id, i.nombre_producto, i.talle, i.color, i.sku, i.precio_unitario_centavos, i.cantidad, i.descuento_porcentaje, i.descuento_centavos,
                (SELECT clave FROM imagen WHERE producto_id = v.producto_id ORDER BY orden, id LIMIT 1) AS foto
           FROM venta_local_item i JOIN variante v ON v.id = i.variante_id WHERE i.venta_id = ? ORDER BY i.id`,
      )
      .bind(id),
    d1.prepare('SELECT m.nombre AS medio, g.monto_centavos, g.referencia FROM venta_local_pago g JOIN medio_pago_local m ON m.id = g.medio_id WHERE g.venta_id = ? ORDER BY g.id').bind(id),
  ]);
  const v = venta.results[0] as { id: number; estado: string; se_puede_anular: number } | undefined;
  if (!v) throw noEncontrado('la venta');
  return { ...v, numero: numero(v.id), se_puede_anular: v.estado === 'completada' && v.se_puede_anular === 1, items: items.results, pagos: pagos.results };
}

const POR_PAGINA = 50;
export async function listarVentas(d1: D1Database, f: { pagina?: number; desde?: string; hasta?: string; q?: string } = {}) {
  const pagina = Math.max(1, f.pagina ?? 1);
  const q = f.q?.trim() ?? '';
  // Se busca por prenda, código, número de venta o monto («62.000», «$ 62000»).
  const monto = /^[$\s\d.,]+$/.test(q) ? Math.round(Number(q.replace(/[$\s.]/g, '').replace(',', '.')) * 100) || -1 : -1;
  const donde = `w.fecha >= ?1 AND w.fecha < ?2 AND (?3 = '' OR w.total_centavos = ?4 OR w.id = CAST(?3 AS INTEGER)
    OR EXISTS (SELECT 1 FROM venta_local_item i WHERE i.venta_id = w.id AND (i.sku = ?3 OR instr(lower(i.nombre_producto), lower(?3)) > 0)))`;
  const datos = [...rango(f.desde, f.hasta), q, monto];
  const [lista, total] = await d1.batch([
    d1
      .prepare(
        `SELECT w.id, w.fecha, w.estado, w.total_centavos, w.nombre_cliente, a.nombre AS vendio,
              (SELECT sum(cantidad) FROM venta_local_item WHERE venta_id = w.id) AS unidades,
              (SELECT nombre_producto FROM venta_local_item WHERE venta_id = w.id ORDER BY id LIMIT 1) AS prenda,
              (SELECT m.clave FROM venta_local_item i JOIN variante v ON v.id = i.variante_id JOIN imagen m ON m.producto_id = v.producto_id WHERE i.venta_id = w.id ORDER BY i.id, m.orden, m.id LIMIT 1) AS foto,
              (SELECT group_concat(m.nombre, ' + ') FROM venta_local_pago g JOIN medio_pago_local m ON m.id = g.medio_id WHERE g.venta_id = w.id) AS medios
         FROM venta_local w JOIN admin a ON a.id = w.admin_id WHERE ${donde} ORDER BY w.fecha DESC, w.id DESC LIMIT ${POR_PAGINA + 1} OFFSET ${(pagina - 1) * POR_PAGINA}`,
      )
      .bind(...datos),
    d1.prepare(`SELECT count(*) AS cantidad, coalesce(sum(w.total_centavos), 0) AS vendido_centavos FROM venta_local w WHERE w.estado = 'completada' AND ${donde}`).bind(...datos),
  ]);
  const ventas = (lista.results as { id: number }[]).slice(0, POR_PAGINA).map((v) => ({ ...v, numero: numero(v.id) }));
  return { ventas, hayMas: lista.results.length > POR_PAGINA, ...(total.results[0] as { cantidad: number; vendido_centavos: number }) };
}

// Anular devuelve el stock y saca la venta de la caja. Solo con su caja abierta: una caja contada no se vuelve a tocar.
export async function anularVenta(d1: D1Database, adminId: number, id: number, motivo: string) {
  // Las tres sentencias llevan la misma condición, así anular dos veces a la vez devuelve el stock una sola.
  const SE_PUEDE = "(SELECT 1 FROM venta_local w JOIN caja k ON k.id = w.caja_id WHERE w.id = ? AND w.estado = 'completada' AND k.abierta = 1)";
  const [, , cambio] = await d1.batch([
    d1
      .prepare(
        `INSERT INTO movimiento_stock (venta_local_id, variante_id, admin_id, tipo, cantidad, nota)
         SELECT venta_id, variante_id, ?, 'devolucion', cantidad, ? FROM venta_local_item WHERE venta_id = ? AND EXISTS ${SE_PUEDE}`,
      )
      .bind(adminId, `Venta ${numero(id)} anulada`, id, id),
    d1
      .prepare(
        `UPDATE variante SET stock = stock + (SELECT cantidad FROM venta_local_item WHERE venta_id = ? AND variante_id = variante.id), actualizado_en = ${AHORA_SQL}
          WHERE id IN (SELECT variante_id FROM venta_local_item WHERE venta_id = ?) AND EXISTS ${SE_PUEDE}`,
      )
      .bind(id, id, id),
    d1.prepare(`UPDATE venta_local SET estado = 'anulada', anulada_por = ?, anulada_en = ${AHORA_SQL}, motivo_anulacion = ? WHERE id = ? AND EXISTS ${SE_PUEDE}`).bind(adminId, motivo, id, id),
  ]);
  const venta = await verVenta(d1, id);
  if (!cambio.meta.changes) throw new ErrorApp(409, venta.estado === 'anulada' ? 'Esta venta ya estaba anulada.' : 'La caja de esta venta ya se cerró: no se puede anular.');
  return venta;
}
