import { beforeEach, expect, test } from 'vitest';
import { armarEmail } from './emails.service';
import { leerConfiguracion } from './configuracion.service';
import { cargarPedido } from './pedidos.service';
import { aprobarCambio, crearSolicitud } from './postventa.service';

// D1 de prueba sobre SQLite en memoria con las migraciones reales (como en pagos-raros.test.ts).
const { readFileSync, readdirSync } = await import('node:fs' as string);
const { DatabaseSync } = await import('node:sqlite' as string);
const MIGRACIONES = new URL('../../migrations/', (import.meta as { url: string }).url);
function d1Falsa() {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  for (const f of readdirSync(MIGRACIONES).sort()) db.exec(readFileSync(new URL(f, MIGRACIONES), 'utf8'));
  const ejecutar = (sql: string, args: unknown[]) => {
    const s = db.prepare(sql);
    if (s.columns().length) return { results: s.all(...(args as never[])), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(s.run(...(args as never[])).changes) } };
  };
  const sentencia = (sql: string, args: unknown[] = []): any => ({
    sql,
    args,
    bind: (...a: unknown[]) => sentencia(sql, a),
    first: async () => ejecutar(sql, args).results[0] ?? null,
    all: async () => ejecutar(sql, args),
    run: async () => ejecutar(sql, args),
  });
  const d1 = { prepare: (sql: string) => sentencia(sql), batch: async (ss: { sql: string; args: unknown[] }[]) => ss.map((s) => ejecutar(s.sql, s.args)) };
  return { db, d1: d1 as unknown as D1Database };
}

let base: ReturnType<typeof d1Falsa>;
let env: Env;
const emails = (tipo: string) => base.db.prepare('SELECT destinatario FROM email_saliente WHERE tipo = ?').all(tipo) as { destinatario: string }[];

beforeEach(() => {
  base = d1Falsa();
  base.db.exec(`INSERT INTO configuracion (clave, valor) VALUES ('email_avisos', '"duena@sukha.test"')`);
  base.db
    .prepare(
      `INSERT INTO pedido (id, token_seguimiento, clave_idempotencia, clienta_id, estado, nombre, email, telefono, dni,
         metodo_entrega, metodo_pago, subtotal_centavos, total_centavos)
       VALUES (12, 'tok', 'idem', 1, 'entregado', 'Ana', 'ana@test.com', '1', '1', 'retiro', 'mercadopago', 10000, 10000)`,
    )
    .run();
  base.db.prepare("INSERT INTO pedido_item (pedido_id, variante_id, nombre_producto, sku, precio_unitario_centavos, cantidad) VALUES (12, 1, 'Remera', 'R1', 5000, 2)").run();
  env = { DB: base.d1, SITE_URL: 'https://tienda.test' } as unknown as Env;
});

test('arrepentimiento: la clienta recibe el email con el código y un segundo pedido no duplica nada', async () => {
  const r = await crearSolicitud(env, 'tok', { tipo: 'arrepentimiento', motivo: null, items: [] });
  expect(r.codigo).toBe(`${r.numero}-A`);
  expect(emails('arrepentimiento_recibido')).toEqual([{ destinatario: 'ana@test.com' }]);
  expect(emails('aviso_postventa')).toEqual([{ destinatario: 'duena@sukha.test' }]);

  const email = armarEmail('arrepentimiento_recibido', await cargarPedido(base.d1, { id: 12 }), await leerConfiguracion(base.d1), 'https://tienda.test');
  expect(email?.asunto).toBe(`Recibimos tu solicitud de arrepentimiento · Código ${r.codigo}`);
  expect(email?.html).toContain(`<strong>${r.codigo}</strong>`);

  const otra = await crearSolicitud(env, 'tok', { tipo: 'arrepentimiento', motivo: null, items: [] });
  expect(otra).toEqual(r);
  expect(emails('arrepentimiento_recibido')).toHaveLength(1);
  expect(base.db.prepare('SELECT count(*) AS n FROM solicitud_postventa').get()).toEqual({ n: 1 });
});

test('un cambio no manda el email del arrepentimiento', async () => {
  const r = await crearSolicitud(env, 'tok', { tipo: 'cambio', motivo: 'Talle', items: [] });
  expect(r.codigo).toBeNull();
  expect(emails('arrepentimiento_recibido')).toHaveLength(0);
});

test('cambio: vuelve al stock lo que tenía, toma lo nuevo y la venta queda con la prenda nueva', async () => {
  base.db.exec(`INSERT INTO talle (id, nombre) VALUES (901, 'M9'), (902, 'L9');
    INSERT INTO variante (id, producto_id, talle_id, sku, stock) VALUES (1, 77, 901, '900001', 0), (2, 77, 902, '900002', 1);`);
  const { id } = await crearSolicitud(env, 'tok', { tipo: 'cambio', motivo: 'Me quedó chico', items: [{ pedidoItemId: 1, cantidad: 1 }] });
  await expect(aprobarCambio(base.d1, 1, id, [{ pedidoItemId: 1, varianteId: 99 }])).rejects.toThrow('Elegí por cuál');
  await aprobarCambio(base.d1, 1, id, [{ pedidoItemId: 1, varianteId: 2 }]);
  expect(base.db.prepare('SELECT id, stock FROM variante ORDER BY id').all()).toEqual([{ id: 1, stock: 1 }, { id: 2, stock: 0 }]);
  expect(base.db.prepare('SELECT variante_id, talle, sku, cantidad FROM pedido_item ORDER BY id').all()).toEqual([
    { variante_id: 1, talle: null, sku: 'R1', cantidad: 1 },
    { variante_id: 2, talle: 'L9', sku: '900002', cantidad: 1 },
  ]);
  await expect(aprobarCambio(base.d1, 1, id, [{ pedidoItemId: 1, varianteId: 1 }])).rejects.toThrow('ya se resolvió');

  // Cambia la que le quedaba por la misma: las dos quedan en un solo renglón. Sin stock no se mueve nada.
  base.db.exec("UPDATE solicitud_postventa SET estado = 'resuelta'");
  const otra = await crearSolicitud(env, 'tok', { tipo: 'cambio', motivo: null, items: [{ pedidoItemId: 1, cantidad: 1 }] });
  base.db.exec('UPDATE variante SET stock = 1 WHERE id = 2');
  await aprobarCambio(base.d1, 1, otra.id, [{ pedidoItemId: 1, varianteId: 2 }]);
  expect(base.db.prepare('SELECT variante_id, cantidad FROM pedido_item').all()).toEqual([{ variante_id: 2, cantidad: 2 }]);
});
