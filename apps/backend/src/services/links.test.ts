import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { expect, test } from 'vitest';
import { NuevoLink, normalizarUrl } from '../validations/links.validation';
import { crearLink, editarLink, eliminarLink, linksPublicos, ordenarLinks } from './links.service';

// D1 mínimo sobre SQLite en memoria (igual que en cabecera.test.ts).
const { DatabaseSync } = await import('node:sqlite' as string);
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
CREATE TABLE configuracion (clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE link (id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, url TEXT NOT NULL, icono TEXT NOT NULL DEFAULT 'personalizado', orden INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1, creado_en TEXT NOT NULL DEFAULT 'x');
`);
const stmt = (sql: string, params: unknown[] = []) => ({
  bind: (...p: unknown[]) => stmt(sql, p),
  all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
  raw: async () => {
    const s = sqlite.prepare(sql);
    s.setReturnArrays(true);
    return s.all(...params);
  },
  run: async () => sqlite.prepare(sql).run(...params),
});
const d1 = { prepare: (sql: string) => stmt(sql), batch: async (l: { run: () => Promise<unknown> }[]) => Promise.all(l.map((s) => s.run())) } as unknown as D1Database;
const db = drizzle(d1, { schema });

test('la dirección se completa sola y no acepta esquemas peligrosos', () => {
  expect(normalizarUrl('www.sukhaind.com.ar')).toBe('https://www.sukhaind.com.ar');
  expect(normalizarUrl('hola@sukha.com', 'email')).toBe('mailto:hola@sukha.com');
  expect(normalizarUrl('+54 9 351 000-0000', 'whatsapp')).toBe('https://wa.me/5493510000000');
  expect(normalizarUrl('/productos')).toBe('/productos');
  expect(NuevoLink.safeParse({ titulo: 'x', url: 'javascript:alert(1)' }).success).toBe(false);
  expect(NuevoLink.safeParse({ titulo: 'x', url: 'data:text/html,hola' }).success).toBe(false);
  expect(NuevoLink.safeParse({ titulo: 'x', url: '//evil.com' }).success).toBe(false);
  expect(NuevoLink.safeParse({ titulo: '   ', url: 'https://a.com' }).success).toBe(false);
  expect(NuevoLink.safeParse({ titulo: 'x', url: 'https://a.com', icono: 'otro' }).success).toBe(false);
});

test('los links se ordenan, se ocultan y solo los activos llegan a la página', async () => {
  const a = await crearLink(db, NuevoLink.parse({ titulo: 'Instagram', url: 'https://instagram.com/sukha', icono: 'instagram' }));
  const b = await crearLink(db, NuevoLink.parse({ titulo: 'Reseñas', url: 'https://g.page/r/abc', icono: 'google' }));
  const c = await crearLink(db, NuevoLink.parse({ titulo: 'Tienda', url: '/productos', icono: 'tienda' }));
  expect((await linksPublicos(db, d1)).links.map((l) => l.titulo)).toEqual(['Instagram', 'Reseñas', 'Tienda']);

  await ordenarLinks(db, [c.id, a.id, b.id]);
  await editarLink(db, a.id, { activo: false });
  const publica = await linksPublicos(db, d1);
  expect(publica.links.map((l) => l.titulo)).toEqual(['Tienda', 'Reseñas']);
  expect(publica.nombre).toBe('Sukhä');
  expect(publica.logo).toBeNull();

  await expect(ordenarLinks(db, [c.id, 999])).rejects.toThrow();
  await expect(editarLink(db, b.id, { url: 'javascript:alert(1)' })).rejects.toThrow();
  expect((await editarLink(db, b.id, { icono: 'whatsapp', url: '3510000000' })).url).toBe('https://wa.me/3510000000');
  await eliminarLink(db, c.id);
  expect((await linksPublicos(db, d1)).links.map((l) => l.titulo)).toEqual(['Reseñas']);
});
