import { beforeEach, expect, test } from 'vitest';
import { CONFIGURACION } from '../validations/tienda.validation';
import { borrarCuenta, cambiarMedio, crearCuenta, editarCuenta, listarCuentas, listarMedios, parteDeLaCopia, tablasDeLaCopia } from './ajustes.service';
import { abrirCaja, verCaja } from './local.service';

const { readFileSync, readdirSync } = await import('node:fs' as string);
const { DatabaseSync } = await import('node:sqlite' as string);
const carpeta = new URL('../../migrations/', (import.meta as any).url);
const migraciones = readdirSync(carpeta).filter((n: string) => n.endsWith('.sql')).sort().map((f: string) => readFileSync(new URL(f, carpeta), 'utf8'));

let sqlite: any;
let d1: D1Database;
let antesDelLote: (() => void) | null; // para simular que algo pasó justo antes de guardar
const uno = (q: string) => sqlite.prepare(q).get() as any;

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  for (const m of migraciones) sqlite.exec(m);
  sqlite.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO admin (id, email, nombre, hash_contrasena) VALUES (1, 'a@a.com', 'Ana', 'x');
    INSERT INTO categoria (id, nombre, slug) VALUES (900, 'Ropa', 'ropa-local');
    INSERT INTO talle (id, nombre) VALUES (901, 'S-l'), (902, 'M-l');
    INSERT INTO producto (id, categoria_id, nombre, slug, precio_centavos, precio_oferta_centavos, precio_costo_centavos, estado, en_tienda) VALUES
      (1, 900, 'Remera', 'remera-l', 1000000, 800000, 300000, 'publicado', 1), (2, 900, 'Solo local', 'local-l', 333333, NULL, NULL, 'borrador', 0), (3, 900, 'Archivada', 'arch-l', 100, NULL, NULL, 'oculto', 1);
    INSERT INTO variante (id, producto_id, talle_id, sku, stock) VALUES (1, 1, 901, '000001', 3), (2, 1, 902, '000002', 1), (3, 2, NULL, '000003', 5), (4, 3, NULL, '000004', 5);`);
  antesDelLote = null;
  const stmt = (q: string, params: any[] = []): any => {
    const correr = () => {
      const s = sqlite.prepare(q);
      if (s.columns().length) return { results: s.all(...params), success: true, meta: {} };
      return { results: [], success: true, meta: { changes: s.run(...params).changes } };
    };
    return { bind: (...p: any[]) => stmt(q, p), all: async () => correr(), run: async () => correr(), correr, escribe: !/^\s*SELECT/i.test(q), first: async () => correr().results[0] ?? null };
  };
  d1 = {
    prepare: (q: string) => stmt(q),
    // Como D1: el lote es una transacción.
    batch: async (lista: any[]) => {
      if (antesDelLote && lista[0].escribe) [antesDelLote, antesDelLote] = [null, antesDelLote()] as any;
      sqlite.exec('BEGIN');
      try {
        const r = lista.map((s) => s.correr());
        sqlite.exec('COMMIT');
        return r;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database;
});


test('vendedoras: alta, edición y borrado sin perder su nombre ni tocar al administrador', async () => {
  const { id } = (await crearCuenta(d1, { nombre: 'Lu', email: 'lu@a.com', activo: true, contrasena: 'una-clave-1' })) as any;
  await expect(crearCuenta(d1, { nombre: 'Otra', email: 'lu@a.com', activo: true, contrasena: 'una-clave-1' })).rejects.toThrow('Ya hay una cuenta');
  const sesion = () => sqlite.exec(`INSERT INTO sesion (token_hash, admin_id, vence_en) VALUES ('t', ${id}, '2999')`);
  sesion();
  await editarCuenta(d1, id, { nombre: 'Lucía' });
  expect(uno('SELECT count(*) AS n FROM sesion').n).toBe(1); // cambiar el nombre no la saca
  await editarCuenta(d1, id, { contrasena: 'otra-clave-2' });
  expect(uno('SELECT count(*) AS n FROM sesion').n).toBe(0);
  sesion();
  await editarCuenta(d1, id, { activo: false });
  expect(uno('SELECT count(*) AS n FROM sesion').n).toBe(0);
  await abrirCaja(d1, id, 1000);
  await borrarCuenta(d1, id);
  expect(await listarCuentas(d1)).toEqual([]);
  expect(await verCaja(d1)).toMatchObject({ abierta_por: 'Lucía' });
  await crearCuenta(d1, { nombre: 'Lu', email: 'lu@a.com', activo: true, contrasena: 'una-clave-1' }); // el email quedó libre
  sqlite.exec("INSERT INTO sesion (token_hash, admin_id, vence_en) VALUES ('a', 1, '2999')");
  await expect(editarCuenta(d1, 1, { activo: false })).rejects.toThrow();
  await expect(borrarCuenta(d1, 1)).rejects.toThrow();
  expect(uno('SELECT activo, borrada, (SELECT count(*) FROM sesion WHERE admin_id = 1) AS sesiones FROM admin WHERE id = 1')).toMatchObject({ activo: 1, borrada: 0, sesiones: 1 });
});

test('medios de pago: siempre queda uno', async () => {
  const medios = (await listarMedios(d1)) as any[];
  for (const m of medios.slice(1)) await cambiarMedio(d1, m.id, false);
  await expect(cambiarMedio(d1, medios[0].id, false)).rejects.toThrow('al menos un medio');
  await cambiarMedio(d1, medios[1].id, true);
  await cambiarMedio(d1, medios[0].id, false);
});

test('copia de seguridad: todas las tablas, sin sesiones ni contraseñas, de a partes', async () => {
  const tablas = (await tablasDeLaCopia(d1));
  expect(tablas).toContain('producto');
  expect(tablas).not.toContain('sesion');
  for (const t of tablas) await parteDeLaCopia(d1, t, 0);
  expect((await parteDeLaCopia(d1, 'admin', 0)).filas[0]).toMatchObject({ nombre: 'Ana', hash_contrasena: '' });
  await expect(parteDeLaCopia(d1, 'sesion', 0)).rejects.toThrow();
  await expect(parteDeLaCopia(d1, 'admin"; DROP TABLE admin; --', 0)).rejects.toThrow();
  const alta = sqlite.prepare('INSERT INTO codigo_borrado (sku) VALUES (?)');
  for (let i = 0; i < 501; i++) alta.run(String(200000 + i));
  const primera = await parteDeLaCopia(d1, 'codigo_borrado', 0);
  expect([primera.filas.length, primera.sigue]).toEqual([500, 500]);
  expect(await parteDeLaCopia(d1, 'codigo_borrado', 500)).toMatchObject({ filas: [{}], sigue: null });
});

test('ajustes del local: valores por defecto', () => {
  expect(CONFIGURACION.caja_fondo_centavos.parse(undefined)).toBeNull();
  expect(CONFIGURACION.etiqueta_tamano.safeParse('10x10').success).toBe(false);
});
