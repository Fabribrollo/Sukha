import { precioVigenteSql } from './promociones.service';
import { numeroPedido } from '../utils/texto';

// Un pedido cuenta como venta desde que se paga y mientras no se reembolse.
const VENDIDO = "estado IN ('pagado', 'en_preparacion', 'enviado', 'listo_para_retirar', 'entregado')";

const filas = <T = Record<string, unknown>>(s: D1PreparedStatement) => s.all<T>().then((r) => r.results);

export function listarPedidos(d1: D1Database, f: { estado?: string; q?: string; pagina?: number; desde?: string; viejasPrimero?: boolean }) {
  const pagina = Math.max(1, f.pagina ?? 1);
  // Busca por número (SUK-0012 o 12), email o nombre.
  const numero = Number(f.q?.replace(/^SUK-?/i, ''));
  // Período: desde una fecha (los chips Hoy, 7 y 30 días). Una fecha que no se entiende se ignora.
  const desde = f.desde && !Number.isNaN(Date.parse(f.desde)) ? new Date(f.desde).toISOString() : null;
  return filas(
    d1
      .prepare(
        `SELECT id, estado, nombre, email, metodo_entrega, metodo_pago, total_centavos, creado_en, canal, telefono, reserva_vence_en,
                (SELECT transporte FROM zona_envio WHERE id = pedido.zona_envio_id) AS transporte,
                (SELECT max(creado_en) FROM historial_estado WHERE pedido_id = pedido.id AND estado_nuevo = 'pagado' AND estado_anterior IS NOT 'pagado') AS pagado_en,
                (SELECT sum(cantidad) FROM pedido_item WHERE pedido_id = pedido.id) AS unidades,
                (SELECT (SELECT clave FROM imagen WHERE producto_id = v.producto_id AND (color_id IS NULL OR color_id = v.color_id) ORDER BY color_id IS NULL, orden, id LIMIT 1)
                   FROM pedido_item i JOIN variante v ON v.id = i.variante_id WHERE i.pedido_id = pedido.id ORDER BY i.id LIMIT 1) AS foto
           FROM pedido
          WHERE (?1 IS NULL OR instr(',' || ?1 || ',', ',' || estado || ',') > 0)
            AND (?2 IS NULL OR id = ?3 OR email LIKE '%' || ?2 || '%' OR nombre LIKE '%' || ?2 || '%')
            AND (?5 IS NULL OR creado_en >= ?5)
          ORDER BY id ${f.viejasPrimero ? 'ASC' : 'DESC'} LIMIT 50 OFFSET ?4`,
      )
      .bind(f.estado ?? null, f.q || null, Number.isInteger(numero) ? numero : -1, (pagina - 1) * 50, desde),
  ).then((r) => r.map((p) => ({ ...p, numero: numeroPedido(p.id as number) })));
}

// Cantidad de pedidos y de productos por estado, para los números al lado de las pestañas.
export const conteosPedidos = (d1: D1Database) => conteos(d1.prepare('SELECT estado, count(*) AS n FROM pedido GROUP BY estado'));
export const conteosProductos = (d1: D1Database) => conteos(d1.prepare('SELECT estado, count(*) AS n FROM producto GROUP BY estado'));
const conteos = (s: D1PreparedStatement) => filas<{ estado: string; n: number }>(s).then((r) => Object.fromEntries(r.map((x) => [x.estado, x.n])));

// Una fila por variante, para llevar el stock a una planilla (Productos → Exportar).
export function stockParaExportar(d1: D1Database) {
  return filas(
    d1.prepare(
      `SELECT p.nombre AS producto, ca.nombre AS categoria, p.estado AS estado_producto, t.nombre AS talle, c.nombre AS color, v.sku,
              v.stock, CASE WHEN v.activa = 1 THEN 'sí' ELSE 'no' END AS activa, ${precioVigenteSql('p')} / 100.0 AS precio
         FROM variante v JOIN producto p ON p.id = v.producto_id JOIN categoria ca ON ca.id = p.categoria_id
         LEFT JOIN talle t ON t.id = v.talle_id LEFT JOIN color c ON c.id = v.color_id
        ORDER BY p.nombre, t.orden, c.orden`,
    ),
  );
}

// La pantalla de inicio: lo pendiente, lo vendido por día (local y online, días de Argentina) y lo que hay que reponer.
export async function resumen(d1: D1Database, desde: string, umbralStock: number) {
  const fotoDe = (v: string) => `(SELECT clave FROM imagen WHERE producto_id = ${v}.producto_id AND (color_id IS NULL OR color_id = ${v}.color_id) ORDER BY color_id IS NULL, orden, id LIMIT 1)`;
  const [pendientes, porDia, preparar, reponer] = await d1.batch([
    d1.prepare(
      `SELECT (SELECT count(*) FROM pedido WHERE estado = 'pendiente_pago') AS esperan_pago,
              (SELECT count(*) FROM pedido WHERE estado IN ('pagado', 'en_preparacion')) AS por_despachar,
              (SELECT count(*) FROM pedido WHERE estado = 'a_revisar') AS a_revisar,
              (SELECT count(*) FROM solicitud_postventa WHERE estado = 'abierta') AS solicitudes_abiertas,
              (SELECT count(*) FROM email_saliente WHERE estado = 'fallido') AS emails_fallidos`,
    ),
    d1
      .prepare(
        `SELECT dia, sum(online) AS online_centavos, sum(local) AS local_centavos FROM (
           SELECT date(creado_en, '-3 hours') AS dia, total_centavos AS online, 0 AS local FROM pedido WHERE ${VENDIDO} AND creado_en >= ?1
           UNION ALL SELECT date(fecha, '-3 hours'), 0, total_centavos FROM venta_local WHERE estado = 'completada' AND fecha >= ?1
         ) GROUP BY dia ORDER BY dia`,
      )
      .bind(`${desde}T03:00:00.000Z`),
    d1.prepare(
      `SELECT (SELECT ${fotoDe('v')} FROM pedido_item i JOIN variante v ON v.id = i.variante_id WHERE i.pedido_id = p.id ORDER BY i.id LIMIT 1) AS foto
         FROM pedido p WHERE estado IN ('pagado', 'en_preparacion') ORDER BY id LIMIT 4`,
    ),
    d1
      .prepare(
        `SELECT v.producto_id, v.stock, p.nombre AS producto, t.nombre AS talle, c.nombre AS color, ${fotoDe('v')} AS foto, count(*) OVER () AS total
           FROM variante v JOIN producto p ON p.id = v.producto_id
           LEFT JOIN talle t ON t.id = v.talle_id LEFT JOIN color c ON c.id = v.color_id
          WHERE v.activa = 1 AND p.estado = 'publicado' AND v.stock <= ? ORDER BY v.stock, p.nombre, t.orden LIMIT 3`,
      )
      .bind(umbralStock),
  ]);
  return { pendientes: pendientes.results[0], porDia: porDia.results, fotos: preparar.results.map((x: any) => x.foto).filter(Boolean), reponer: reponer.results };
}

// Los últimos 10 números del teléfono: así «+54 9 299 555-0104» y «299 5550104» son la misma clienta.
const telSql = (c: string) => `substr(replace(replace(replace(replace(replace(${c}, ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), -10)`;
const ultimosDiez = (t: string) => t.replace(/[\s()+-]/g, '').slice(-10);
const DEL_LOCAL = "venta_local WHERE estado = 'completada' AND telefono_cliente IS NOT NULL AND telefono_cliente <> ''";

// Las de la tienda y las que dejaron el teléfono en el local, juntas: el teléfono une las dos. Si dos fichas de la tienda
// comparten el número, lo del local se le suma solo a la primera.
export const listarClientas = (d1: D1Database) =>
  filas<Clienta>(
    d1.prepare(
      `WITH local AS (
         SELECT ${telSql('telefono_cliente')} AS tel, max(nombre_cliente) AS nombre, max(telefono_cliente) AS telefono, count(*) AS compras, sum(total_centavos) AS total, max(fecha) AS ultima, min(fecha) AS primera
           FROM ${DEL_LOCAL} GROUP BY tel),
       web AS (
         SELECT c.*, ${telSql("coalesce(c.telefono, '')")} AS tel, count(p.id) AS compras, coalesce(sum(p.total_centavos), 0) AS total, max(p.creado_en) AS ultima
           FROM clienta c LEFT JOIN pedido p ON p.clienta_id = c.id AND p.${VENDIDO} GROUP BY c.id),
       numerada AS (SELECT *, row_number() OVER (PARTITION BY tel ORDER BY id) AS n FROM web)
       SELECT w.id, w.email, w.nombre, w.telefono, w.acepta_novedades, w.creado_en, w.compras AS compras_online, coalesce(l.compras, 0) AS compras_local,
              w.total + coalesce(l.total, 0) AS total_centavos, nullif(max(coalesce(w.ultima, ''), coalesce(l.ultima, '')), '') AS ultima_compra
         FROM numerada w LEFT JOIN local l ON l.tel = w.tel AND w.n = 1 AND w.tel <> ''
       UNION ALL
       SELECT NULL, NULL, nombre, telefono, 0, primera, 0, compras, total, ultima FROM local WHERE tel NOT IN (SELECT tel FROM web)
        ORDER BY ultima_compra DESC NULLS LAST, creado_en DESC LIMIT 2000`,
    ),
  );
export type Clienta = { id: number | null; email: string | null; nombre: string | null; telefono: string | null; acepta_novedades: number; creado_en: string; compras_online: number; compras_local: number; total_centavos: number; ultima_compra: string | null };

// Todo lo que compró: por su ficha en la tienda y, si se pide con teléfono, también en el local.
export const comprasDeClienta = (d1: D1Database, id: number, telefono: string) => {
  const foto = '(SELECT (SELECT clave FROM imagen WHERE producto_id = v.producto_id AND (color_id IS NULL OR color_id = v.color_id) ORDER BY color_id IS NULL, orden, id LIMIT 1) FROM variante v WHERE v.id = i.variante_id)';
  const primera = (tabla: string, columna: string) => `(SELECT json_object('nombre', i.nombre_producto, 'foto', ${foto}) FROM ${tabla} i WHERE i.${columna} = x.id ORDER BY i.id LIMIT 1) AS prenda, (SELECT count(*) FROM ${tabla} WHERE ${columna} = x.id) AS prendas`;
  return filas<{ id: number; canal: 'online' | 'local'; fecha: string; total_centavos: number; prenda: string; prendas: number }>(
    d1
      .prepare(
        `SELECT x.id, 'online' AS canal, x.creado_en AS fecha, x.total_centavos, ${primera('pedido_item', 'pedido_id')} FROM pedido x WHERE x.clienta_id = ?1 AND x.${VENDIDO}
         UNION ALL
         SELECT x.id, 'local', x.fecha, x.total_centavos, ${primera('venta_local_item', 'venta_id')} FROM (SELECT * FROM ${DEL_LOCAL}) x WHERE ?2 <> '' AND ${telSql('x.telefono_cliente')} = ?2
          ORDER BY fecha DESC LIMIT 50`,
      )
      .bind(id, ultimosDiez(telefono)),
  ).then((l) => l.map(({ prenda, ...c }) => ({ ...c, ...(JSON.parse(prenda ?? '{}') as { nombre?: string; foto?: string | null }) })));
};

// Para abrir en Excel: separador punto y coma y BOM, que es lo que espera Excel en español.
export function aCsv(lista: Record<string, unknown>[]) {
  if (!lista.length) return '﻿';
  const columnas = Object.keys(lista[0]);
  const celda = (v: unknown) => {
    let texto = v == null ? '' : String(v);
    // Evita que Excel interprete como fórmula un texto cargado por una clienta.
    if (/^[=+\-@]/.test(texto)) texto = `'${texto}`;
    return `"${texto.replaceAll('"', '""')}"`;
  };
  return `﻿${[columnas.join(';'), ...lista.map((f) => columnas.map((c) => celda(f[c])).join(';'))].join('\r\n')}`;
}

export const pedidosParaExportar = (d1: D1Database, desde: string, hasta: string) =>
  filas(
    d1
      .prepare(
        `SELECT 'SUK-' || printf('%04d', id) AS numero, creado_en, estado, nombre, email, telefono, dni, metodo_entrega,
                calle, altura, piso_depto, localidad, provincia, codigo_postal, sucursal_correo, numero_seguimiento, metodo_pago,
                subtotal_centavos / 100.0 AS subtotal, descuento_centavos / 100.0 AS descuento,
                envio_centavos / 100.0 AS envio, total_centavos / 100.0 AS total, cuit, factura_numero
           FROM pedido WHERE creado_en >= ? AND creado_en < ? ORDER BY id`,
      )
      .bind(desde, hasta),
  );

// ───────────── Reporte de ventas ─────────────
// Una venta es un pedido pagado (VENDIDO). Lo vendido = prendas menos descuentos, sin el envío; los descuentos y el envío
// cobrado se muestran aparte. Las fechas son días de Argentina (UTC-3), "desde" y "hasta" incluidos.

// Reporte del período, con la tienda y el local juntos o uno solo. Vendido = prendas menos descuentos, sin el envío.
// Una venta online es un pedido pagado (VENDIDO); una del local, la que no se anuló.
// La ganancia resta el costo guardado en cada venta del local; las online no lo guardan, y usan el costo de hoy del producto.
// Las prendas sin costo quedan afuera de la ganancia y se informan aparte (sin_costo).
export type Canal = 'online' | 'local';
export async function reporteDeVentas(d1: D1Database, q: { desde: string; hasta: string; antesDesde?: string; antesHasta?: string; canal?: Canal }) {
  const enDias = (columna: string) => `date(${columna}, '-3 hours') BETWEEN ?1 AND ?2 AND ?3`;
  const VENTA = `WITH venta AS (
      SELECT 'online' AS canal, id, date(creado_en, '-3 hours') AS dia, subtotal_centavos - descuento_centavos AS total, subtotal_centavos AS prendas, descuento_centavos AS descuento, envio_centavos AS envio, metodo_pago, metodo_entrega, zona_envio_id
        FROM pedido WHERE ${VENDIDO} AND ${enDias('creado_en')} <> 'local'
      UNION ALL
      SELECT 'local', id, date(fecha, '-3 hours'), total_centavos, subtotal_centavos, descuento_centavos, 0, NULL, NULL, NULL
        FROM venta_local WHERE estado = 'completada' AND ${enDias('fecha')} <> 'online')`;
  // Cada prenda, con su parte del descuento de toda la venta.
  const ITEM = `${VENTA}, item AS (
      SELECT r.*, pr.id AS producto_id, pr.marca_id, coalesce(r.costo, pr.precio_costo_centavos) * r.cantidad AS costo_total, coalesce(pr.nombre, r.nombre) AS producto FROM (
        SELECT i.variante_id, i.nombre_producto AS nombre, i.cantidad, NULL AS costo, i.cantidad * i.precio_unitario_centavos * 1.0 * v.total / nullif(v.prendas, 0) AS neto
          FROM venta v JOIN pedido_item i ON v.canal = 'online' AND i.pedido_id = v.id
        UNION ALL
        SELECT i.variante_id, i.nombre_producto, i.cantidad, i.costo_unitario_centavos, (i.cantidad * i.precio_unitario_centavos - i.descuento_centavos) * 1.0 * v.total / nullif(v.prendas, 0)
          FROM venta v JOIN venta_local_item i ON v.canal = 'local' AND i.venta_id = v.id
      ) r LEFT JOIN variante va ON va.id = r.variante_id LEFT JOIN producto pr ON pr.id = va.producto_id)`;
  const SUMAS = `sum(cantidad) AS unidades, CAST(round(coalesce(sum(neto), 0)) AS INTEGER) AS ventas_centavos,
      CAST(round(coalesce(sum(CASE WHEN costo_total IS NOT NULL THEN neto END), 0)) AS INTEGER) AS con_costo_centavos, coalesce(sum(costo_total), 0) AS costo_centavos,
      coalesce(sum(CASE WHEN costo_total IS NULL THEN cantidad END), 0) AS sin_costo`;
  const consulta = (sql: string, desde = q.desde, hasta = q.hasta) => d1.prepare(sql).bind(desde, hasta, q.canal ?? '');
  const [totales, prendas, porDia, productos, pagos, zonas, marcas, antes] = await d1.batch([
    consulta(`${VENTA} SELECT count(*) AS ventas, coalesce(sum(total), 0) AS ventas_centavos, coalesce(sum(prendas), 0) AS prendas_centavos, coalesce(sum(descuento), 0) AS descuentos_centavos, coalesce(sum(envio), 0) AS envios_centavos,
        coalesce(sum(CASE canal WHEN 'local' THEN total END), 0) AS local_centavos, coalesce(sum(CASE canal WHEN 'online' THEN total END), 0) AS online_centavos FROM venta`),
    consulta(`${ITEM} SELECT ${SUMAS} FROM item`),
    consulta(`${VENTA} SELECT dia, count(*) AS ventas, coalesce(sum(CASE canal WHEN 'local' THEN total END), 0) AS local_centavos, coalesce(sum(CASE canal WHEN 'online' THEN total END), 0) AS online_centavos FROM venta GROUP BY dia ORDER BY dia`),
    consulta(`${ITEM} SELECT producto, producto_id, (SELECT clave FROM imagen m WHERE m.producto_id = item.producto_id ORDER BY m.orden, m.id LIMIT 1) AS foto, ${SUMAS}
        FROM item GROUP BY coalesce(producto_id, nombre) ORDER BY unidades DESC, ventas_centavos DESC LIMIT 500`),
    // Lo del local sale de sus pagos, que pueden ser varios por venta.
    consulta(`${VENTA} SELECT clave, count(*) AS ventas, sum(monto) AS ventas_centavos FROM (
          SELECT CASE metodo_pago WHEN 'mercadopago' THEN 'Mercado Pago' ELSE 'Transferencia' END AS clave, total AS monto FROM venta WHERE canal = 'online'
          UNION ALL SELECT m.nombre, g.monto_centavos FROM venta v JOIN venta_local_pago g ON v.canal = 'local' AND g.venta_id = v.id JOIN medio_pago_local m ON m.id = g.medio_id
        ) GROUP BY clave ORDER BY ventas_centavos DESC`),
    consulta(`${VENTA} SELECT CASE WHEN metodo_entrega = 'retiro' THEN 'Retiro en el local' ELSE coalesce(z.nombre, 'Sin zona') END AS clave, count(*) AS ventas, sum(total) AS ventas_centavos
        FROM venta LEFT JOIN zona_envio z ON z.id = zona_envio_id WHERE canal = 'online' GROUP BY clave ORDER BY ventas_centavos DESC`),
    consulta(`${ITEM} SELECT coalesce(m.nombre, 'Sin marca') AS clave, ${SUMAS} FROM item LEFT JOIN marca m ON m.id = marca_id GROUP BY clave ORDER BY ventas_centavos DESC`),
    consulta(`${VENTA} SELECT coalesce(sum(total), 0) AS total FROM venta`, q.antesDesde ?? '', q.antesHasta ?? ''),
  ]);
  const t = totales.results[0] as Record<string, number>;
  const p = prendas.results[0] as Record<string, number>;
  return {
    desde: q.desde,
    hasta: q.hasta,
    totales: { ...t, unidades: p.unidades ?? 0, con_costo_centavos: p.con_costo_centavos, costo_centavos: p.costo_centavos, sin_costo: p.sin_costo, promedio_centavos: t.ventas ? Math.round(t.ventas_centavos / t.ventas) : 0, antes_centavos: (antes.results[0] as { total: number }).total },
    porDia: porDia.results,
    productos: productos.results,
    pagos: pagos.results,
    zonas: zonas.results,
    marcas: marcas.results,
  };
}
