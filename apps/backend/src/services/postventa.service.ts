import type { z } from 'zod';
import { SIN_EMAIL } from '../compartido';
import { ErrorApp, guardando, noEncontrado, violaCheck } from '../utils/errores';
import { AHORA_SQL } from '../utils/http';
import { nuevoToken } from '../utils/crypto';
import type { EdicionSolicitud, NuevaSolicitud } from '../validations/tienda.validation';
import { leerConfiguracion } from './configuracion.service';
import { cargarPedido } from './pedidos.service';
import { numeroPedido } from '../utils/texto';
import { codigoArrepentimiento } from './plantillas.service';

// Arrepentimiento, cambio o devolución. La inicia la clienta desde el seguimiento de su pedido (o el arrepentimiento, desde
// el botón del pie); queda registrada para el panel y avisa por email. El reembolso en sí se hace desde Mercado Pago o por
// transferencia. El arrepentimiento además le manda a la clienta el email con el código de su solicitud (Disp. 954/2025).
const ESTADOS_CON_POSTVENTA = ['pagado', 'en_preparacion', 'enviado', 'listo_para_retirar', 'entregado'];

export async function crearSolicitud(env: Env, token: string, d: z.infer<typeof NuevaSolicitud>) {
  const d1 = env.DB;
  const pedido = await cargarPedido(d1, { token });
  if (!ESTADOS_CON_POSTVENTA.includes(pedido.estado)) {
    throw new ErrorApp(409, 'Este pedido no admite solicitudes en su estado actual.');
  }
  // Un segundo arrepentimiento del mismo pedido (doble clic, o lo pide otra vez) devuelve el que ya estaba, sin otro email.
  const esArrepentimiento = d.tipo === 'arrepentimiento';
  if (esArrepentimiento) {
    const previa = await d1
      .prepare("SELECT id FROM solicitud_postventa WHERE pedido_id = ? AND tipo = 'arrepentimiento'")
      .bind(pedido.id)
      .first<{ id: number }>();
    if (previa) return { id: previa.id, numero: pedido.numero, codigo: codigoArrepentimiento(pedido.numero) };
  }
  // Sin detalle, la solicitud abarca todo el pedido.
  const items = d.items.length ? d.items : pedido.items.map((i) => ({ pedidoItemId: i.id, cantidad: i.cantidad }));
  for (const item of items) {
    const original = pedido.items.find((i) => i.id === item.pedidoItemId);
    if (!original || item.cantidad > original.cantidad) throw new ErrorApp(400, 'Las prendas indicadas no coinciden con el pedido.');
  }

  const solicitud = await d1
    .prepare('INSERT INTO solicitud_postventa (pedido_id, tipo, motivo) VALUES (?, ?, ?) RETURNING id')
    .bind(pedido.id, d.tipo, d.motivo)
    .first<{ id: number }>();
  const { email_avisos } = await leerConfiguracion(d1);
  await d1.batch([
    ...items.map((i) =>
      d1.prepare('INSERT INTO solicitud_item (solicitud_id, pedido_item_id, cantidad) VALUES (?, ?, ?)').bind(solicitud!.id, i.pedidoItemId, i.cantidad),
    ),
    ...(email_avisos
      ? [d1.prepare("INSERT INTO email_saliente (pedido_id, destinatario, tipo) VALUES (?, ?, 'aviso_postventa')").bind(pedido.id, email_avisos)]
      : []),
    ...(esArrepentimiento
      ? [d1.prepare("INSERT INTO email_saliente (pedido_id, destinatario, tipo) VALUES (?, ?, 'arrepentimiento_recibido')").bind(pedido.id, pedido.email)]
      : []),
  ]);
  return { id: solicitud!.id, numero: pedido.numero, codigo: esArrepentimiento ? codigoArrepentimiento(pedido.numero) : null };
}

export async function listarSolicitudes(d1: D1Database, estado?: string) {
  const { results } = await d1
    .prepare(
      `SELECT s.*, p.estado AS pedido_estado, p.nombre, p.email, p.total_centavos,
              (SELECT json_group_array(json_object('pedidoItemId', si.pedido_item_id, 'cantidad', si.cantidad, 'nombre', pi.nombre_producto, 'talle', pi.talle, 'color', pi.color))
                 FROM solicitud_item si JOIN pedido_item pi ON pi.id = si.pedido_item_id WHERE si.solicitud_id = s.id) AS items
         FROM solicitud_postventa s JOIN pedido p ON p.id = s.pedido_id
        WHERE (?1 IS NULL OR s.estado = ?1) ORDER BY s.id DESC LIMIT 200`,
    )
    .bind(estado ?? null)
    .all<Record<string, unknown>>();
  return results.map((s) => ({ ...s, items: JSON.parse(s.items as string) }));
}

// Una solicitud con lo que hace falta para resolverla: la foto de cada prenda y las otras variantes del mismo producto.
export async function verSolicitud(d1: D1Database, id: number) {
  const s = await d1
    .prepare(
      `SELECT s.*, p.nombre, p.telefono, p.total_centavos, p.id AS pedido_id,
              (SELECT json_group_array(json_object('pedidoItemId', pi.id, 'cantidad', si.cantidad, 'comprada', pi.cantidad, 'nombre', pi.nombre_producto, 'talle', pi.talle, 'color', pi.color, 'varianteId', pi.variante_id, 'precioCentavos', pi.precio_unitario_centavos,
                 'foto', (SELECT clave FROM imagen WHERE producto_id = v.producto_id AND (color_id IS NULL OR color_id = v.color_id) ORDER BY color_id IS NULL, orden, id LIMIT 1),
                 'opciones', json((SELECT json_group_array(json_object('id', o.id, 'talle', t.nombre, 'color', c.nombre, 'stock', o.stock, 'renglon', (SELECT id FROM pedido_item WHERE pedido_id = s.pedido_id AND variante_id = o.id)) ORDER BY c.orden, t.orden)
                    FROM variante o LEFT JOIN talle t ON t.id = o.talle_id LEFT JOIN color c ON c.id = o.color_id WHERE o.producto_id = v.producto_id AND o.activa = 1 AND o.id <> v.id))))
                 FROM solicitud_item si JOIN pedido_item pi ON pi.id = si.pedido_item_id JOIN variante v ON v.id = pi.variante_id WHERE si.solicitud_id = s.id) AS items
         FROM solicitud_postventa s JOIN pedido p ON p.id = s.pedido_id WHERE s.id = ?`,
    )
    .bind(id)
    .first<Record<string, unknown> & { estado: string; tipo: string; pedido_id: number; pedido_estado: string }>();
  if (!s) throw noEncontrado('la solicitud');
  return { ...s, numero: numeroPedido(s.pedido_id), items: JSON.parse(s.items as string) as ItemSolicitud[] };
}
type ItemSolicitud = { pedidoItemId: number; cantidad: number; comprada: number; nombre: string; talle: string | null; color: string | null; varianteId: number; precioCentavos: number; foto: string | null; opciones: { id: number; talle: string | null; color: string | null; stock: number; renglon: number | null }[] };

// Aprueba un cambio: lo que tenía vuelve al stock, se toma lo nuevo y la venta queda con la prenda nueva (así, si después se
// reembolsa, vuelve al stock la que corresponde). Todo junto o nada.
export async function aprobarCambio(d1: D1Database, adminId: number, id: number, elegidas: { pedidoItemId: number; varianteId: number }[]) {
  const s = await verSolicitud(d1, id);
  if (s.tipo !== 'cambio' || s.estado !== 'abierta') throw new ErrorApp(409, 'Este pedido de cambio ya se resolvió.');
  if (['pendiente_pago', 'cancelado', 'reembolsado', 'a_revisar'].includes(s.pedido_estado)) throw new ErrorApp(409, 'Esta venta no está pagada: no hay prendas para cambiar.');
  const ABIERTA = "(SELECT estado FROM solicitud_postventa WHERE id = ?) = 'abierta'";
  const sentencias: D1PreparedStatement[] = [];
  const notas: string[] = [];
  for (const item of s.items) {
    const nueva = item.opciones.find((o) => o.id === elegidas.find((e) => e.pedidoItemId === item.pedidoItemId)?.varianteId);
    if (!nueva) throw new ErrorApp(400, `Elegí por cuál se cambia: ${item.nombre}.`);
    if (item.cantidad > item.comprada) throw new ErrorApp(409, 'Parte de estas prendas ya se cambió.');
    const que = (x: { talle: string | null; color: string | null }) => [x.talle, x.color].filter(Boolean).join(' ') || 'único';
    const nota = `Cambio de ${que(item)} por ${que(nueva)}`;
    notas.push(`${item.nombre}: ${nota.toLowerCase()}`);
    for (const [variante, delta, tipo] of [[item.varianteId, item.cantidad, 'devolucion'], [nueva.id, -item.cantidad, 'reserva']] as const)
      sentencias.push(
        d1.prepare(`UPDATE variante SET stock = stock + ?, actualizado_en = ${AHORA_SQL} WHERE id = ? AND ${ABIERTA}`).bind(delta, variante, id),
        d1.prepare(`INSERT INTO movimiento_stock (variante_id, pedido_id, admin_id, tipo, cantidad, nota) SELECT ?, ?, ?, ?, ?, ? WHERE ${ABIERTA}`).bind(variante, s.pedido_id, adminId, tipo, delta, nota, id),
      );
    // La venta queda con la prenda nueva. Cada variante tiene un solo renglón: si la nueva ya estaba, se suman las unidades.
    const parcial = item.cantidad < item.comprada;
    if (parcial) sentencias.push(d1.prepare(`UPDATE pedido_item SET cantidad = cantidad - ? WHERE id = ? AND ${ABIERTA}`).bind(item.cantidad, item.pedidoItemId, id));
    if (nueva.renglon) {
      sentencias.push(d1.prepare(`UPDATE pedido_item SET cantidad = cantidad + ? WHERE id = ? AND ${ABIERTA}`).bind(item.cantidad, nueva.renglon, id));
      if (!parcial)
        sentencias.push(
          d1.prepare(`UPDATE OR REPLACE solicitud_item SET pedido_item_id = ? WHERE pedido_item_id = ? AND ${ABIERTA}`).bind(nueva.renglon, item.pedidoItemId, id),
          d1.prepare(`DELETE FROM pedido_item WHERE id = ? AND ${ABIERTA}`).bind(item.pedidoItemId, id),
        );
    } else if (parcial)
      sentencias.push(
        d1
          .prepare(
            `INSERT INTO pedido_item (pedido_id, variante_id, nombre_producto, talle, color, sku, precio_unitario_centavos, cantidad)
             SELECT i.pedido_id, v.id, i.nombre_producto, ?, ?, v.sku, i.precio_unitario_centavos, ? FROM pedido_item i JOIN variante v ON v.id = ? WHERE i.id = ? AND ${ABIERTA}`,
          )
          .bind(nueva.talle, nueva.color, item.cantidad, nueva.id, item.pedidoItemId, id),
      );
    else
      sentencias.push(
        d1.prepare(`UPDATE pedido_item SET variante_id = ?1, talle = ?2, color = ?3, sku = (SELECT sku FROM variante WHERE id = ?1) WHERE id = ?4 AND (SELECT estado FROM solicitud_postventa WHERE id = ?5) = 'abierta'`).bind(nueva.id, nueva.talle, nueva.color, item.pedidoItemId, id),
      );
  }
  sentencias.push(
    d1
      .prepare(`INSERT INTO historial_estado (pedido_id, admin_id, estado_anterior, estado_nuevo, nota) SELECT id, ?, estado, estado, ? FROM pedido WHERE id = ? AND ${ABIERTA}`)
      .bind(adminId, notas.join('. '), s.pedido_id, id),
    // Última: si dos personas lo aprueban a la vez, solo una mueve el stock.
    d1.prepare(`UPDATE solicitud_postventa SET estado = 'aprobada', actualizado_en = ${AHORA_SQL} WHERE id = ? AND estado = 'abierta'`).bind(id),
  );
  try {
    const r = await d1.batch(sentencias);
    if (!r.at(-1)!.meta.changes) throw new ErrorApp(409, 'Este pedido de cambio ya se resolvió.');
  } catch (e) {
    if (violaCheck(e, 'stock')) throw new ErrorApp(409, 'No hay stock de la prenda nueva.');
    throw e;
  }
  return { ok: true };
}

export async function editarSolicitud(d1: D1Database, id: number, d: z.infer<typeof EdicionSolicitud>) {
  const fila = await d1
    .prepare(
      `UPDATE solicitud_postventa
          SET estado = coalesce(?, estado),
              reembolso_centavos = CASE WHEN ? THEN ? ELSE reembolso_centavos END,
              actualizado_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ? RETURNING *`,
    )
    .bind(d.estado ?? null, d.reembolsoCentavos !== undefined ? 1 : 0, d.reembolsoCentavos ?? null, id)
    .first();
  if (!fila) throw noEncontrado('la solicitud');
  return fila;
}

// Clienta cargada desde el panel. Sin email, uno inventado a partir del teléfono, igual que en las ventas a mano.
export const crearClienta = (d1: D1Database, d: { nombre: string; telefono: string; email?: string | null }) =>
  guardando('una clienta', async () =>
    d1
      .prepare('INSERT INTO clienta (email, nombre, telefono, token_baja) VALUES (?, ?, ?, ?) RETURNING id')
      .bind(d.email ?? `${d.telefono.replace(/\D/g, '')}${SIN_EMAIL}`, d.nombre, d.telefono, crypto.randomUUID())
      .first<{ id: number }>(),
  );

// ───────────── Novedades (newsletter) ─────────────

export async function suscribir(d1: D1Database, email: string) {
  await d1
    .prepare(
      `INSERT INTO clienta (email, acepta_novedades, acepta_novedades_en, token_baja)
       VALUES (?1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?2)
       ON CONFLICT (email) DO UPDATE SET
         acepta_novedades_en = CASE WHEN clienta.acepta_novedades = 0 THEN excluded.acepta_novedades_en ELSE clienta.acepta_novedades_en END,
         acepta_novedades = 1`,
    )
    .bind(email, nuevoToken())
    .run();
}

export async function darDeBaja(d1: D1Database, tokenBaja: string) {
  const r = await d1.prepare('UPDATE clienta SET acepta_novedades = 0 WHERE token_baja = ?').bind(tokenBaja).run();
  if (!r.meta.changes) throw noEncontrado('la suscripción');
}
