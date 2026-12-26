import { drizzle } from 'drizzle-orm/d1';
import { expect, test } from 'vitest';
import { crearProductosEnLote, crearVariante, duplicarProducto, editarProducto, eliminarProducto, obtenerProducto } from './catalogo-admin.service';
import { productoVisibleSql } from './catalogo.service';

const { readFileSync, readdirSync } = await import('node:fs' as string);
const { DatabaseSync } = await import('node:sqlite' as string);
// Base con las migraciones de verdad, así también se prueba que la 0018 aplica.
const sqlite = new DatabaseSync(':memory:');
const carpeta = new URL('../../migrations/', (import.meta as any).url);
for (const f of readdirSync(carpeta).filter((n: string) => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL(f, carpeta), 'utf8'));
sqlite.exec(`INSERT INTO admin (id, email, nombre, hash_contrasena) VALUES (1, 'a@a.com', 'A', 'x');
INSERT INTO categoria (id, nombre, slug) VALUES (900, 'Prueba', 'prueba-pos');
INSERT INTO talle (id, nombre) VALUES (901, 'T1-pos'), (902, 'T2-pos'), (903, 'T3-pos');`);

const stmt = (sql: string, params: any[] = []): any => ({
  bind: (...p: any[]) => stmt(sql, p),
  all: async () => ({ results: sqlite.prepare(sql).all(...params), success: true, meta: {} }),
  first: async () => sqlite.prepare(sql).get(...params) ?? null,
  run: async () => ({ results: [], success: true, meta: { changes: sqlite.prepare(sql).run(...params).changes } }),
  raw: async () => {
    const s = sqlite.prepare(sql);
    s.setReturnArrays(true);
    return s.all(...params);
  },
});
const d1 = {
  prepare: (sql: string) => stmt(sql),
  batch: async (lista: any[]) => {
    const r = [];
    for (const s of lista) r.push(await s.all());
    return r;
  },
} as unknown as D1Database;
const db = drizzle(d1) as any;
const skus = () => sqlite.prepare('SELECT sku FROM variante ORDER BY id').all().map((v: any) => v.sku);

test('las variantes nuevas llevan un código de 6 dígitos seguido, y las SKU viejas no cuentan', async () => {
  const prenda = (nombre: string, talles: number[]) => ({ nombre, categoriaId: 900, precioCentavos: 1000, variantes: talles.map((talleId) => ({ talleId, stock: 2 })) });
  await crearProductosEnLote(d1, 1, { productos: [prenda('Uno', [901, 902]), prenda('Dos', [901])] } as any);
  expect(skus()).toEqual(['000001', '000002', '000003']);
  // El stock inicial de cada una quedó en el libro.
  expect(sqlite.prepare('SELECT count(*) AS n FROM movimiento_stock').get()).toEqual({ n: 3 });

  const { id } = sqlite.prepare("SELECT id FROM producto WHERE nombre = 'Dos'").get() as { id: number };
  sqlite.exec(`INSERT INTO variante (producto_id, talle_id, sku) VALUES (${id}, 903, 'DOS-T903-C0')`);
  await crearVariante(d1, db, 1, id, { talleId: 902, stock: 0 });
  await duplicarProducto(db, id);
  expect(skus()).toEqual(['000001', '000002', '000003', 'DOS-T903-C0', '000004', '000005', '000006', '000007']);
});

test('un producto solo del local no se ve ni se compra en la web, y guarda su costo', async () => {
  const visibles = () => sqlite.prepare(`SELECT p.id FROM producto p WHERE ${productoVisibleSql('p')}`).all().length;
  const { id } = sqlite.prepare("SELECT id FROM producto WHERE nombre = 'Uno'").get() as { id: number };
  sqlite.exec(`UPDATE producto SET estado = 'publicado' WHERE id = ${id}`);
  expect(visibles()).toBe(1);
  await editarProducto(db, id, { enTienda: 0, precioCostoCentavos: 650 } as any);
  expect(visibles()).toBe(0);
  expect(await obtenerProducto(db, id)).toMatchObject({ enTienda: 0, precioCostoCentavos: 650 });
});

test('la 0019 pasa las SKU viejas al código de 6 dígitos, sin repetir y sin tocar las que ya lo tienen', () => {
  const antes = sqlite.prepare('SELECT id, sku FROM variante').all() as { id: number; sku: string }[];
  expect(antes.some((v) => !/^\d{6}$/.test(v.sku))).toBe(true);
  sqlite.exec(readFileSync(new URL('0019_codigos_de_6_digitos.sql', carpeta), 'utf8'));
  const despues = new Map((sqlite.prepare('SELECT id, sku FROM variante').all() as { id: number; sku: string }[]).map((v) => [v.id, v.sku]));
  for (const v of antes) /^\d{6}$/.test(v.sku) ? expect(despues.get(v.id)).toBe(v.sku) : expect(despues.get(v.id)).toMatch(/^\d{6}$/);
  expect(new Set(despues.values()).size).toBe(antes.length);
});

test('el código de una variante borrada no se vuelve a usar, tampoco si se borró con su producto', async () => {
  const [ultimo] = skus().sort().slice(-1);
  const { producto_id } = sqlite.prepare('SELECT producto_id FROM variante WHERE sku = ?').get(ultimo) as { producto_id: number };
  expect(await eliminarProducto(d1, { delete: async () => {} } as any, producto_id)).toBe('borrado');
  expect(skus()).not.toContain(ultimo);
  const { id } = sqlite.prepare("SELECT id FROM producto WHERE nombre = 'Uno'").get() as { id: number };
  await crearVariante(d1, db, 1, id, { talleId: 903, stock: 0 });
  expect(skus()).toContain(String(Number(ultimo) + 1).padStart(6, '0'));
});
