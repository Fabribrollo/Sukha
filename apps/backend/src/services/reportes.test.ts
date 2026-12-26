import { expect, test } from 'vitest';
import { comprasDeClienta, listarClientas, reporteDeVentas, resumen } from './reportes.service';
import { crearClienta } from './postventa.service';

// D1 de prueba sobre SQLite en memoria con las migraciones reales (como en postventa.test.ts).
const { readFileSync, readdirSync } = await import('node:fs' as string);
const { DatabaseSync } = await import('node:sqlite' as string);
const MIGRACIONES = new URL('../../migrations/', (import.meta as { url: string }).url);
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
for (const f of readdirSync(MIGRACIONES).sort()) db.exec(readFileSync(new URL(f, MIGRACIONES), 'utf8'));
const sentencia = (sql: string, args: unknown[] = []): any => {
  const todo = () => ({ results: db.prepare(sql).all(...(args as never[])) });
  return { bind: (...a: unknown[]) => sentencia(sql, a), all: async () => todo(), first: async () => todo().results[0] ?? null, todo };
};
const d1 = { prepare: (sql: string) => sentencia(sql), batch: async (ss: { todo: () => unknown }[]) => ss.map((s) => s.todo()) } as unknown as D1Database;

test('clientas: une la tienda y el local por el teléfono, y suma lo vendido por día de Argentina', async () => {
  const { id } = (await crearClienta(d1, { nombre: 'Ana', telefono: '+54 9 299 555-0104', email: null }))!;
  const otra = (await crearClienta(d1, { nombre: 'Ana 2', telefono: '299 5550104', email: 'ana2@test.com' }))!;
  await expect(crearClienta(d1, { nombre: 'Ana', telefono: '+54 9 299 555-0104', email: null })).rejects.toThrow('Ya existe');
  db.exec(`INSERT INTO pedido (id, token_seguimiento, clave_idempotencia, clienta_id, estado, nombre, email, telefono, dni, metodo_entrega, metodo_pago, subtotal_centavos, total_centavos, creado_en)
      VALUES (1, 't', 'i', ${id}, 'pagado', 'Ana', 'a@a.com', '1', '1', 'retiro', 'transferencia', 1000, 1000, '2026-12-20T02:00:00.000Z');
    INSERT INTO pedido_item (pedido_id, variante_id, nombre_producto, sku, precio_unitario_centavos, cantidad) VALUES (1, 1, 'Remera', '1', 1000, 1);
    INSERT INTO venta_local (id, clave_idempotencia, caja_id, admin_id, nombre_cliente, telefono_cliente, subtotal_centavos, total_centavos, fecha, estado) VALUES
      (1, 'a', 1, 1, 'Ana P', '2995550104', 500, 500, '2026-12-21T15:00:00.000Z', 'completada'),
      (2, 'b', 1, 1, 'Ana P', '2995550104', 900, 900, '2026-12-21T15:00:00.000Z', 'anulada'),
      (3, 'c', 1, 1, 'Bea', '299 444-1111', 700, 700, '2026-12-21T15:00:00.000Z', 'completada');`);
  const lista = await listarClientas(d1);
  expect(lista.map((c) => [c.nombre, c.compras_online, c.compras_local, c.total_centavos])).toEqual([['Ana', 1, 1, 1500], ['Bea', 0, 1, 700], ['Ana 2', 0, 0, 0]]);
  expect(lista[2].id).toBe(otra.id);
  expect((await comprasDeClienta(d1, id, '299-555-0104')).map((c) => [c.canal, c.total_centavos, c.nombre])).toEqual([['local', 500, undefined], ['online', 1000, 'Remera']]);
  const r = await resumen(d1, '2026-12-19', 2);
  expect(r.porDia).toEqual([{ dia: '2026-12-19', online_centavos: 1000, local_centavos: 0 }, { dia: '2026-12-21', online_centavos: 0, local_centavos: 1200 }]);
  expect(r.pendientes).toMatchObject({ por_despachar: 1, esperan_pago: 0 });
});

test('reporte: junta los dos canales, reparte el descuento de la venta y deja afuera de la ganancia lo que no tiene costo', async () => {
  db.exec(`DELETE FROM pedido_item; DELETE FROM pedido; DELETE FROM venta_local;
    INSERT INTO producto (id, nombre, slug, precio_centavos, precio_costo_centavos, categoria_id) VALUES (50, 'Blusa', 'blusa-r', 1000, 400, 1), (51, 'Jean', 'jean-r', 2000, NULL, 1);
    INSERT INTO variante (id, producto_id, sku, stock) VALUES (50, 50, '900050', 1), (51, 51, '900051', 1);
    INSERT INTO pedido (id, token_seguimiento, clave_idempotencia, clienta_id, estado, nombre, email, telefono, dni, metodo_entrega, metodo_pago, subtotal_centavos, descuento_centavos, envio_centavos, total_centavos, creado_en)
      VALUES (9, 't9', 'i9', 1, 'pagado', 'Ana', 'a@a.com', '1', '1', 'retiro', 'transferencia', 3000, 300, 500, 3200, '2026-12-02T02:00:00.000Z');
    INSERT INTO pedido_item (pedido_id, variante_id, nombre_producto, sku, precio_unitario_centavos, cantidad) VALUES (9, 50, 'Blusa', '1', 1000, 1), (9, 51, 'Jean', '2', 2000, 1);
    INSERT INTO venta_local (id, clave_idempotencia, caja_id, admin_id, subtotal_centavos, total_centavos, fecha) VALUES (9, 'l9', 1, 1, 1800, 1800, '2026-12-03T15:00:00.000Z');
    INSERT INTO venta_local_item (venta_id, variante_id, nombre_producto, sku, precio_unitario_centavos, costo_unitario_centavos, cantidad, descuento_porcentaje, descuento_centavos) VALUES (9, 50, 'Blusa', '1', 1000, 300, 2, 10, 200);
    INSERT INTO venta_local_pago (venta_id, medio_id, monto_centavos) SELECT 9, id, CASE es_efectivo WHEN 1 THEN 800 ELSE 1000 END FROM medio_pago_local WHERE es_efectivo = 1 OR nombre = 'Transferencia';`);
  const r: any = await reporteDeVentas(d1, { desde: '2026-12-01', hasta: '2026-12-31', antesDesde: '2026-12-01', antesHasta: '2026-12-02' });
  expect(r.totales).toMatchObject({ ventas: 2, unidades: 4, ventas_centavos: 4500, local_centavos: 1800, online_centavos: 2700, envios_centavos: 500, con_costo_centavos: 2700, costo_centavos: 1000, sin_costo: 1, antes_centavos: 2700 });
  expect(r.porDia).toEqual([{ dia: '2026-12-01', ventas: 1, local_centavos: 0, online_centavos: 2700 }, { dia: '2026-12-03', ventas: 1, local_centavos: 1800, online_centavos: 0 }]);
  expect(r.productos[0]).toMatchObject({ producto: 'Blusa', unidades: 3, ventas_centavos: 2700, costo_centavos: 1000 });
  expect(r.pagos.map((p: any) => [p.clave, p.ventas_centavos])).toEqual([['Transferencia', 3700], ['Efectivo', 800]]);
  const local: any = await reporteDeVentas(d1, { desde: '2026-12-01', hasta: '2026-12-31', canal: 'local' });
  expect([local.totales.ventas_centavos, local.zonas]).toEqual([1800, []]);
});
