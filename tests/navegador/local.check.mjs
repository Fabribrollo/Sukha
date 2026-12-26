// Cobro del local de punta a punta contra la API y la D1 local: abrir caja, vender, reenviar, anular y cerrar. Borra lo que crea.
import assert from 'node:assert/strict';
import { api, cookieAdmin, LOCAL, sql } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const c = await cookieAdmin();
const pedir = async (metodo, ruta, cuerpo, estado) => {
  const r = await api(metodo, `/admin/local${ruta}`, cuerpo, c);
  assert.equal(r.status, estado, `${metodo} ${ruta}: ${r.status} ${r.texto}`);
  return r.json;
};
const t = Date.now();
const cobro = await pedir('GET', '/cobro', undefined, 200);
console.log(`cobro: ${cobro.prendas.length} prendas, ${Date.now() - t} ms`);
assert.equal(cobro.caja, null, 'hay una caja abierta: cerrala antes de correr esta prueba');
const p = cobro.prendas.find((x) => x.stock >= 2 && x.precio_centavos > 0);
const stock = async () => (await pedir('GET', '/cobro', undefined, 200)).prendas.find((x) => x.id === p.id).stock;
const venta = { claveIdempotencia: crypto.randomUUID(), items: [{ varianteId: p.id, cantidad: 2, descuentoPorcentaje: 50 }], pagos: [{ medioId: cobro.medios[0].id, montoCentavos: p.precio_centavos }] };
await pedir('POST', '/ventas', venta, 409);
const caja = await pedir('POST', '/caja', { aperturaCentavos: 100000 }, 201);
let v;
try {
  // Dos envíos iguales a la vez: una sola venta.
  const [a, b] = await Promise.all([pedir('POST', '/ventas', venta, 201), pedir('POST', '/ventas', venta, 201)]);
  v = a;
  assert.equal(a.id, b.id);
  assert.equal(await stock(), p.stock - 2);
  assert.equal((await pedir('GET', '/ventas', undefined, 200)).ventas[0].id, v.id);
  await pedir('POST', '/caja/movimientos', { tipo: 'egreso', montoCentavos: 30000, concepto: 'Prueba' }, 201);
  assert.equal((await pedir('GET', '/caja', undefined, 200)).caja.esperado_centavos, 70000 + p.precio_centavos);
  assert.equal((await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Prueba' }, 200)).estado, 'anulada');
  await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Prueba' }, 409);
  assert.equal(await stock(), p.stock);
  assert.equal((await pedir('POST', '/caja/cerrar', { contadoCentavos: 70000 }, 200)).diferencia_centavos, 0);
  console.log('OK', v.numero, p.nombre);
} finally {
  const ventas = `(SELECT id FROM venta_local WHERE caja_id = ${caja.id})`;
  // Si la prueba se cortó antes de anular, primero vuelve el stock.
  sql(`UPDATE variante SET stock = ${p.stock} WHERE id = ${p.id}; DELETE FROM movimiento_stock WHERE venta_local_id IN ${ventas}; DELETE FROM venta_local_pago WHERE venta_id IN ${ventas}; DELETE FROM venta_local_item WHERE venta_id IN ${ventas}; DELETE FROM venta_local WHERE caja_id = ${caja.id}; DELETE FROM movimiento_caja WHERE caja_id = ${caja.id}; DELETE FROM caja WHERE id = ${caja.id}`);
}
