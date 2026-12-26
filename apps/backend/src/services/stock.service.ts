import { ErrorApp } from '../utils/errores';
import { AHORA_SQL, ahora, rango } from '../utils/http';
import { leerConfiguracion } from './configuracion.service';
import { precioVigenteSql } from './promociones.service';

// Pantallas de stock del panel: cuánto hay de cada variante, lo que llegó y el libro de movimientos. Es el mismo stock para el
// local y la tienda online.

const POR_PAGINA = 50;
const FOTO = '(SELECT clave FROM imagen WHERE producto_id = p.id ORDER BY orden, id LIMIT 1)';
const VARIANTES = `FROM variante v JOIN producto p ON p.id = v.producto_id LEFT JOIN talle t ON t.id = v.talle_id LEFT JOIN color c ON c.id = v.color_id LEFT JOIN marca m ON m.id = p.marca_id`;
const VIGENTE = "v.activa = 1 AND p.estado <> 'oculto'";
// Se busca por nombre, marca, talle o color (todas las palabras) o por el código exacto. `?1` es un JSON con las palabras.
const COINCIDE = `(v.sku = json_extract(?1, '$[0]') OR NOT EXISTS (SELECT 1 FROM json_each(?1) j WHERE instr(lower(p.nombre || ' ' || coalesce(m.nombre, '') || ' ' || coalesce(t.nombre, '') || ' ' || coalesce(c.nombre, '')), j.value) = 0))`;
const palabras = (q = '') => JSON.stringify(q.trim().toLowerCase().split(/\s+/).filter(Boolean));

export async function verStock(d1: D1Database, f: { ver?: 'agotados' | 'pocos'; q?: string; pagina?: number; ids?: number[]; producto?: number } = {}) {
  const umbral = (await leerConfiguracion(d1)).stock_bajo_umbral;
  const todas = f.ids || f.producto; // pedidas a propósito: sin páginas
  const desde = (Math.max(1, f.pagina ?? 1) - 1) * POR_PAGINA;
  const ver = f.ver === 'agotados' ? 'AND v.stock = 0' : f.ver === 'pocos' ? 'AND v.stock BETWEEN 1 AND ?2' : 'AND ?2 >= 0';
  const [lista, totales] = await d1.batch([
    d1
      .prepare(
        `SELECT v.id, p.id AS producto_id, p.nombre, t.nombre AS talle, c.nombre AS color, c.hex, v.sku, v.stock, p.precio_centavos, ${FOTO} AS foto ${VARIANTES}
          WHERE ${VIGENTE} AND ${COINCIDE} ${ver} AND (?3 = '[]' OR v.id IN (SELECT value FROM json_each(?3))) AND (?4 = 0 OR p.id = ?4)
          ORDER BY v.stock > ?2, v.stock = 0 DESC, ${f.ver || !f.q ? 'v.stock, ' : ''}p.nombre, c.orden, t.orden, v.id LIMIT ${todas ? 500 : POR_PAGINA + 1} OFFSET ${desde}`,
      )
      .bind(palabras(f.q), umbral, JSON.stringify(f.ids ?? []), f.producto ?? 0),
    d1
      .prepare(
        `SELECT coalesce(sum(v.stock = 0), 0) AS agotados, coalesce(sum(v.stock BETWEEN 1 AND ?1), 0) AS pocos, coalesce(sum(v.stock), 0) AS unidades,
                coalesce(sum(v.stock * p.precio_costo_centavos), 0) AS costo_centavos, coalesce(sum(CASE WHEN p.precio_costo_centavos IS NULL THEN v.stock ELSE 0 END), 0) AS sin_costo,
                coalesce(sum(v.stock * ${precioVigenteSql('p')}), 0) AS venta_centavos ${VARIANTES} WHERE ${VIGENTE}`,
      )
      .bind(umbral),
  ]);
  const variantes = todas ? lista.results : lista.results.slice(0, POR_PAGINA);
  return { variantes, hayMas: lista.results.length > variantes.length, umbral, ...(totales.results[0] as object) };
}

// Llegó mercadería: suma todo junto o nada. La nota guarda el distribuidor y la fecha es la misma en todas las filas, así
// después se lo reconoce como un solo ingreso (movimientos y etiquetas de «lo último que llegó»).
export async function ingresar(d1: D1Database, adminId: number, items: { varianteId: number; cantidad: number }[], distribuidor: string | null) {
  const datos = JSON.stringify(items.map((i) => [i.varianteId, i.cantidad]));
  const { results } = await d1.prepare('SELECT count(*) AS n FROM variante WHERE id IN (SELECT value ->> 0 FROM json_each(?))').bind(datos).all<{ n: number }>();
  if (results[0].n !== items.length) throw new ErrorApp(409, 'Una de las prendas ya no existe. Actualizá la página.');
  await d1.batch([
    d1
      .prepare(`UPDATE variante SET stock = stock + (SELECT value ->> 1 FROM json_each(?1) WHERE value ->> 0 = variante.id), actualizado_en = ${AHORA_SQL} WHERE id IN (SELECT value ->> 0 FROM json_each(?1))`)
      .bind(datos),
    d1
      .prepare("INSERT INTO movimiento_stock (variante_id, admin_id, tipo, cantidad, nota, creado_en) SELECT value ->> 0, ?2, 'carga', value ->> 1, ?3, ?4 FROM json_each(?1)")
      .bind(datos, adminId, distribuidor, ahora()),
  ]);
  return { unidades: items.reduce((n, i) => n + i.cantidad, 0) };
}

// Lo último que llegó, por variante. Una carga rápida guarda sus prendas de a una: cuenta todo lo cargado en los 5 minutos previos.
export async function ultimoIngreso(d1: D1Database) {
  const { results } = await d1
    .prepare(
      `SELECT v.id, p.id AS producto_id, p.nombre, t.nombre AS talle, c.nombre AS color, v.sku, p.precio_centavos, ${FOTO} AS foto, sum(x.cantidad) AS cantidad, max(x.creado_en) AS fecha
         FROM movimiento_stock x JOIN variante v ON v.id = x.variante_id JOIN producto p ON p.id = v.producto_id LEFT JOIN talle t ON t.id = v.talle_id LEFT JOIN color c ON c.id = v.color_id
        WHERE ${VIGENTE} AND x.tipo = 'carga' AND x.creado_en >= (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', max(creado_en), '-5 minutes') FROM movimiento_stock WHERE tipo = 'carga')
        GROUP BY v.id ORDER BY p.nombre, c.orden, t.orden`,
    )
    .all<{ fecha: string }>();
  return { variantes: results, fecha: results.map((r) => r.fecha).sort().at(-1) ?? null };
}

// Qué pasó, en palabras del panel.
const QUE = `CASE WHEN x.tipo = 'venta_local' THEN 'Venta en el local'
  WHEN x.tipo = 'reserva' THEN 'Venta online'
  WHEN x.tipo = 'liberacion' THEN 'Venta online cancelada'
  WHEN x.tipo = 'devolucion' AND x.venta_local_id IS NOT NULL THEN 'Venta anulada'
  WHEN x.tipo = 'devolucion' THEN 'Devolución'
  WHEN x.tipo = 'carga' AND x.nota = 'Stock inicial' THEN 'Prenda nueva'
  WHEN x.tipo = 'carga' THEN 'Llegó mercadería'
  ELSE 'Corrección a mano' END`;
const TIPOS = { local: "(x.venta_local_id IS NOT NULL OR x.tipo = 'venta_local')", online: 'x.pedido_id IS NOT NULL', llego: "x.tipo = 'carga'", mano: "x.tipo = 'ajuste'" };
export type TipoMovimiento = keyof typeof TIPOS;

export async function listarMovimientos(d1: D1Database, f: { desde?: string; hasta?: string; q?: string; ver?: TipoMovimiento; pagina?: number } = {}, limite = POR_PAGINA) {
  const { results } = await d1
    .prepare(
      `SELECT x.id, x.creado_en AS fecha, x.tipo, ${QUE} AS que, x.cantidad, x.nota, p.nombre, t.nombre AS talle, c.nombre AS color, v.sku, coalesce(a.nombre, 'Tienda') AS quien, ${FOTO} AS foto
         FROM movimiento_stock x JOIN variante v ON v.id = x.variante_id JOIN producto p ON p.id = v.producto_id
         LEFT JOIN talle t ON t.id = v.talle_id LEFT JOIN color c ON c.id = v.color_id LEFT JOIN marca m ON m.id = p.marca_id LEFT JOIN admin a ON a.id = x.admin_id
        WHERE x.creado_en >= ?2 AND x.creado_en < ?3 AND ${COINCIDE} ${f.ver ? `AND ${TIPOS[f.ver]}` : ''}
        ORDER BY x.creado_en DESC, x.id DESC LIMIT ${limite + 1} OFFSET ${(Math.max(1, f.pagina ?? 1) - 1) * limite}`,
    )
    .bind(palabras(f.q), ...rango(f.desde, f.hasta))
    .all();
  return { movimientos: results.slice(0, limite), hayMas: results.length > limite };
}

// Para la hoja de Stock: una venta o un ingreso de varias prendas cuenta como un solo movimiento.
export const ultimosMovimientos = (d1: D1Database) =>
  d1
    .prepare(
      `SELECT max(x.creado_en) AS fecha, x.tipo, ${QUE} AS que, sum(x.cantidad) AS cantidad FROM (SELECT * FROM movimiento_stock ORDER BY id DESC LIMIT 200) x
        GROUP BY x.tipo, coalesce('l' || x.venta_local_id, 'p' || x.pedido_id, 'f' || substr(x.creado_en, 1, 19) || coalesce(x.nota, '')) ORDER BY max(x.id) DESC LIMIT 5`,
    )
    .all()
    .then((r) => r.results);
