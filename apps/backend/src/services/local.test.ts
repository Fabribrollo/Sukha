import { beforeEach, expect, test } from 'vitest';
import { NuevaVentaLocal } from '../validations/local.validation';
import { eliminarProducto, guardarVariantes } from './catalogo-admin.service';
import { abrirCaja, anularVenta, cerrarCaja, datosDeCobro, dejadoEnCaja, listarCierres, listarVentas, moverCaja, vender, verCaja, verVenta } from './local.service';
import { ingresar, listarMovimientos, ultimoIngreso, ultimosMovimientos, verStock } from './stock.service';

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

const EFECTIVO = 1;
const DEBITO = 2;
const venta = (d: object) => NuevaVentaLocal.parse({ claveIdempotencia: crypto.randomUUID(), pagos: [], ...d });
const stock = (id: number) => uno(`SELECT stock FROM variante WHERE id = ${id}`).stock;
const vacio = () => expect(uno('SELECT (SELECT count(*) FROM venta_local) + (SELECT count(*) FROM venta_local_item) + (SELECT count(*) FROM venta_local_pago) AS n').n).toBe(0);

test('venta con descuento y dos medios: precio de oferta, costo congelado, stock y libro', async () => {
  await abrirCaja(d1, 1, 500000);
  // 2 × 8.000 + 3.333,33 = 19.333,33; 10 % = 1.933,33
  const d = venta({ items: [{ varianteId: 1, cantidad: 2 }, { varianteId: 3, cantidad: 1 }], descuentoPorcentaje: 10, pagos: [{ medioId: EFECTIVO, montoCentavos: 740000 }, { medioId: DEBITO, montoCentavos: 1000000 }] });
  const v: any = await vender(d1, 1, d);
  expect(v).toMatchObject({ numero: '0001', subtotal_centavos: 1933333, descuento_centavos: 193333, total_centavos: 1740000, vendio: 'Ana', se_puede_anular: true });
  expect(JSON.stringify(v)).not.toMatch(/costo/);
  expect([stock(1), stock(3)]).toEqual([1, 4]);
  expect(uno('SELECT costo_unitario_centavos AS c FROM venta_local_item WHERE variante_id = 1').c).toBe(300000);
  expect(uno("SELECT sum(cantidad) AS n FROM movimiento_stock WHERE tipo = 'venta_local' AND venta_local_id = 1").n).toBe(-3);
  // Reenviar la misma venta (doble toque) no vende de nuevo.
  expect((await vender(d1, 1, d)).id).toBe(v.id);
  expect(stock(1)).toBe(1);
  expect((await listarVentas(d1)).ventas).toMatchObject([{ numero: '0001', unidades: 3, medios: 'Efectivo + Débito' }]);
});

test('no se vende sin caja, sin stock, con pagos que no cierran, un medio inexistente o algo archivado', async () => {
  const d = (o = {}) => venta({ items: [{ varianteId: 2, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 800000 }], ...o });
  await expect(vender(d1, 1, d())).rejects.toThrow('abrir la caja');
  await abrirCaja(d1, 1, 0);
  await expect(vender(d1, 1, d({ items: [{ varianteId: 2, cantidad: 2 }] }))).rejects.toThrow('quedan 1');
  await expect(vender(d1, 1, d({ pagos: [{ medioId: EFECTIVO, montoCentavos: 1000000 }] }))).rejects.toThrow('Los pagos suman');
  await expect(vender(d1, 1, d({ pagos: [{ medioId: 99, montoCentavos: 800000 }] }))).rejects.toThrow('medio de pago');
  await expect(vender(d1, 1, d({ items: [{ varianteId: 4, cantidad: 1 }] }))).rejects.toThrow('ya no está a la venta');
  await expect(vender(d1, 1, d({ fecha: '2999-01-01T00:00:00Z' }))).rejects.toThrow('futura');
  vacio();
  expect(stock(2)).toBe(1);
  expect(NuevaVentaLocal.safeParse({ ...d(), items: [{ varianteId: 2, cantidad: 1 }, { varianteId: 2, cantidad: 1 }] }).success).toBe(false);
});

test('si la web vende la última unidad, o se cierra la caja, justo antes de guardar, no queda nada a medias', async () => {
  await abrirCaja(d1, 1, 0);
  const d = () => venta({ items: [{ varianteId: 3, cantidad: 1 }, { varianteId: 2, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 1133333 }] });
  antesDelLote = () => sqlite.exec('UPDATE variante SET stock = 0 WHERE id = 2');
  await expect(vender(d1, 1, d())).rejects.toThrow('se vendió recién');
  vacio();
  expect(stock(3)).toBe(5);
  sqlite.exec('UPDATE variante SET stock = 1 WHERE id = 2');
  antesDelLote = () => sqlite.exec("UPDATE caja SET abierta = 0, cerrada_por = 1, cerrada_en = 'x', esperado_centavos = 0, contado_centavos = 0");
  await expect(vender(d1, 1, d())).rejects.toThrow('abrir la caja');
  vacio();
  expect([stock(2), stock(3)]).toEqual([1, 5]);
});

test('anular devuelve el stock una sola vez y saca la plata de la caja; con la caja cerrada no se puede', async () => {
  await abrirCaja(d1, 1, 0);
  const vende = () => vender(d1, 1, venta({ items: [{ varianteId: 1, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 800000 }] }));
  const a = await vende();
  expect(await anularVenta(d1, 1, a.id, 'Se arrepintió')).toMatchObject({ estado: 'anulada', motivo_anulacion: 'Se arrepintió', se_puede_anular: false });
  await expect(anularVenta(d1, 1, a.id, 'Otra vez')).rejects.toThrow('ya estaba anulada');
  expect(stock(1)).toBe(3);
  expect(uno('SELECT sum(cantidad) AS n FROM movimiento_stock WHERE venta_local_id = 1').n).toBe(0);
  expect(await verCaja(d1)).toMatchObject({ esperado_centavos: 0, medios: [] });
  const b = await vende();
  await cerrarCaja(d1, 1, { contadoCentavos: 800000, nota: null });
  await expect(anularVenta(d1, 1, b.id, 'Tarde')).rejects.toThrow('ya se cerró');
  expect(stock(1)).toBe(2);
  await expect(anularVenta(d1, 1, 99, 'x')).rejects.toThrow('No se encontró');
});

test('caja: una sola abierta, y el cierre compara lo contado con el efectivo que tenía que haber', async () => {
  await abrirCaja(d1, 1, 100000);
  await expect(abrirCaja(d1, 1, 0)).rejects.toThrow('Ya hay una caja abierta');
  await vender(d1, 1, venta({ items: [{ varianteId: 1, cantidad: 2 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 600000 }, { medioId: DEBITO, montoCentavos: 1000000 }] }));
  await moverCaja(d1, 1, { tipo: 'ingreso', montoCentavos: 50000, concepto: 'Cambio' });
  expect(await moverCaja(d1, 1, { tipo: 'egreso', montoCentavos: 200000, concepto: 'Bolsas' })).toMatchObject({ esperado_centavos: 550000 });
  expect(await cerrarCaja(d1, 1, { contadoCentavos: 540000, nota: null })).toMatchObject({ esperado_centavos: 550000, diferencia_centavos: -10000 });
  await expect(cerrarCaja(d1, 1, { contadoCentavos: 0, nota: null })).rejects.toThrow('ya está cerrada');
  await expect(moverCaja(d1, 1, { tipo: 'egreso', montoCentavos: 1, concepto: 'x' })).rejects.toThrow('abrir la caja');
  expect(await verCaja(d1)).toBeNull();
  await abrirCaja(d1, 1, 0);
});

test('libreta: guarda la fecha real; regalo del 100 % sin pagos; lo vendido en el local no se borra', async () => {
  await abrirCaja(d1, 1, 0);
  const v = await vender(d1, 1, venta({ items: [{ varianteId: 3, cantidad: 1 }], descuentoPorcentaje: 100, fecha: '2026-12-20T15:00:00Z' }));
  expect(await verVenta(d1, v.id)).toMatchObject({ fecha: '2026-12-20T15:00:00.000Z', total_centavos: 0, pagos: [] });
  expect(await eliminarProducto(d1, {} as any, 2)).toBe('oculto');
  const cobro = await datosDeCobro(d1);
  expect(cobro.prendas.map((p: any) => p.id).sort()).toEqual([1, 2]);
  expect(cobro.medios).toHaveLength(5);
  expect(JSON.stringify(cobro)).not.toMatch(/costo/);
});

test('descuento por prenda y sobre toda la venta: primero el de la prenda, después el general; anular deja todo como estaba', async () => {
  await abrirCaja(d1, 1, 0);
  // 2 × 8.000 con 25 % = 12.000; 3.333,33 sin descuento; subtotal 15.333,33; 10 % = 1.533,33
  const items = [{ varianteId: 1, cantidad: 2, descuentoPorcentaje: 25 }, { varianteId: 3, cantidad: 1 }];
  const v: any = await vender(d1, 1, venta({ items, descuentoPorcentaje: 10, pagos: [{ medioId: EFECTIVO, montoCentavos: 1380000 }] }));
  expect(v).toMatchObject({ subtotal_centavos: 1533333, descuento_centavos: 153333, total_centavos: 1380000 });
  expect(v.items).toMatchObject([{ precio_unitario_centavos: 800000, descuento_porcentaje: 25, descuento_centavos: 400000 }, { descuento_porcentaje: 0, descuento_centavos: 0 }]);
  expect(await verCaja(d1)).toMatchObject({ esperado_centavos: 1380000 });
  await anularVenta(d1, 1, v.id, 'Prueba');
  expect([stock(1), stock(3)]).toEqual([3, 5]);
  expect(await verCaja(d1)).toMatchObject({ esperado_centavos: 0 });
  // Una prenda de regalo dentro de una venta, y un porcentaje imposible.
  const regalo = await vender(d1, 1, venta({ items: [{ varianteId: 1, cantidad: 1, descuentoPorcentaje: 100 }, { varianteId: 3, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 333333 }] }));
  expect(regalo).toMatchObject({ total_centavos: 333333 });
  expect(NuevaVentaLocal.safeParse({ claveIdempotencia: crypto.randomUUID(), pagos: [], items: [{ varianteId: 1, cantidad: 1, descuentoPorcentaje: 101 }] }).success).toBe(false);
});

test('filtros de las ventas, movimientos del efectivo y cierres', async () => {
  await abrirCaja(d1, 1, 100000);
  const v: any = await vender(d1, 1, venta({ items: [{ varianteId: 3, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 100000 }, { medioId: DEBITO, montoCentavos: 233333 }] }));
  await moverCaja(d1, 1, { tipo: 'egreso', montoCentavos: 50000, concepto: 'Bolsas' });
  const caja: any = await verCaja(d1);
  expect(caja).toMatchObject({ ventas: 1, vendido_centavos: 333333, esperado_centavos: 150000 });
  expect(caja.movimientos.map((m: any) => [m.tipo, m.concepto, m.monto_centavos]).sort()).toEqual([['egreso', 'Bolsas', 50000], ['venta', 'Venta 0001', 100000]]);
  const n = async (f: object) => (await listarVentas(d1, f)).cantidad;
  expect([await n({}), await n({ q: 'SOLO' }), await n({ q: '000003' }), await n({ q: '$ 3.333,33' }), await n({ q: 'nada' })]).toEqual([1, 1, 1, 1, 0]);
  // De 00:00 a 24:00 de Argentina.
  sqlite.exec("UPDATE venta_local SET fecha = '2026-12-25T02:59:00.000Z'");
  expect([await n({ desde: '2026-12-24', hasta: '2026-12-24' }), await n({ desde: '2026-12-25', hasta: '2026-12-25' })]).toEqual([1, 0]);
  await cerrarCaja(d1, 1, { contadoCentavos: 140000, dejadoCentavos: 40000, nota: null });
  expect(await dejadoEnCaja(d1)).toMatchObject({ dejado_centavos: 40000 });
  expect(await listarCierres(d1)).toMatchObject([{ vendido_centavos: 333333, diferencia_centavos: -10000, cerro: 'Ana' }]);
  expect(await listarCierres(d1, '2020-01-01', '2020-01-02')).toEqual([]);
  expect(v.items[0]).toHaveProperty('foto');
});

// ───────────── Pantallas de stock (stock.service.ts), con la misma base ─────────────

test('stock: agotados primero, búsqueda por palabras o código y totales', async () => {
  sqlite.exec('UPDATE variante SET stock = 0 WHERE id = 2; UPDATE variante SET stock = 2 WHERE id = 1');
  const todo: any = await verStock(d1);
  expect(todo.variantes.map((v: any) => v.id)).toEqual([2, 1, 3]); // la archivada no está
  expect(todo).toMatchObject({ agotados: 1, pocos: 1, unidades: 7, costo_centavos: 600000, sin_costo: 5, venta_centavos: 2 * 800000 + 5 * 333333, hayMas: false });
  const ids = async (f: object) => ((await verStock(d1, f)).variantes as any[]).map((v) => v.id);
  expect(await ids({ ver: 'agotados' })).toEqual([2]);
  expect(await ids({ ver: 'pocos' })).toEqual([1]);
  expect(await ids({ q: 'REMERA s-l' })).toEqual([1]);
  expect(await ids({ q: '000003' })).toEqual([3]);
  expect(await ids({ q: 'nada' })).toEqual([]);
  expect(await ids({ ids: [3, 1] })).toEqual([1, 3]);
});

test('llegó mercadería: suma todo junto, queda como un solo ingreso y aparece en los movimientos', async () => {
  expect(await ingresar(d1, 1, [{ varianteId: 1, cantidad: 6 }, { varianteId: 3, cantidad: 2 }], 'Mangusco')).toEqual({ unidades: 8 });
  expect([stock(1), stock(3)]).toEqual([9, 7]);
  await expect(ingresar(d1, 1, [{ varianteId: 1, cantidad: 1 }, { varianteId: 99, cantidad: 1 }], null)).rejects.toThrow('ya no existe');
  expect(stock(1)).toBe(9);
  expect(((await ultimoIngreso(d1)).variantes as any[]).map((v) => [v.id, v.cantidad])).toEqual([[1, 6], [3, 2]]);
  await abrirCaja(d1, 1, 0);
  const v = await vender(d1, 1, venta({ items: [{ varianteId: 1, cantidad: 1 }, { varianteId: 3, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 800000 + 333333 }] }));
  await anularVenta(d1, 1, v.id, 'error');
  expect((await ultimosMovimientos(d1)).map((m: any) => [m.que, m.cantidad])).toEqual([['Venta anulada', 2], ['Venta en el local', -2], ['Llegó mercadería', 8]]);
  const que = async (f: object) => ((await listarMovimientos(d1, f)).movimientos as any[]).map((m) => `${m.que} ${m.cantidad}`);
  expect(await que({ ver: 'llego', q: 'remera' })).toEqual(['Llegó mercadería 6']);
  expect(await que({ ver: 'local' })).toHaveLength(4);
  expect(await que({ ver: 'online' })).toEqual([]);
  expect(await que({ hasta: '2020-01-01' })).toEqual([]);
});

test('tabla de variantes: cambia, crea, saca y pausa la que ya se vendió', async () => {
  await abrirCaja(d1, 1, 0);
  await vender(d1, 1, venta({ items: [{ varianteId: 1, cantidad: 1 }], pagos: [{ medioId: EFECTIVO, montoCentavos: 800000 }] }));
  sqlite.exec("INSERT INTO color (id, nombre) VALUES (950, 'Verde-l')");
  // La pantalla se abrió antes de la venta (veía 3) y pone 5: son 2 más, no 5.
  const r = await guardarVariantes(d1, 1, 1, { celdas: [{ talleId: 901, colorId: null, stock: 5, antes: 3 }, { talleId: 901, colorId: 950, stock: 4, antes: 0 }, { talleId: 902, colorId: 950, stock: 0, antes: 0 }], quitar: [2] });
  expect(r).toEqual({ pausadas: 0 });
  expect(stock(1)).toBe(4);
  expect(uno('SELECT 1 FROM variante WHERE id = 2')).toBeUndefined();
  const nuevas = sqlite.prepare('SELECT sku, stock FROM variante WHERE color_id = 950 ORDER BY talle_id').all().map((x: any) => ({ ...x }));
  expect(nuevas).toEqual([{ sku: '000005', stock: 4 }, { sku: '000006', stock: 0 }]);
  expect(uno("SELECT count(*) AS n FROM movimiento_stock WHERE nota = 'Stock inicial'").n).toBe(1);
  // La 1 ya se vendió: se pausa. Después se la vuelve a poner.
  expect(await guardarVariantes(d1, 1, 1, { celdas: [], quitar: [1] })).toEqual({ pausadas: 1 });
  expect({ ...uno('SELECT activa, stock FROM variante WHERE id = 1') }).toEqual({ activa: 0, stock: 4 });
  await guardarVariantes(d1, 1, 1, { celdas: [{ talleId: 901, colorId: null, stock: 4, antes: 4 }], quitar: [] });
  expect(uno('SELECT activa FROM variante WHERE id = 1').activa).toBe(1);
  // No toca variantes de otro producto ni deja el stock en negativo.
  await guardarVariantes(d1, 1, 1, { celdas: [], quitar: [3] });
  expect(stock(3)).toBe(5);
  await expect(guardarVariantes(d1, 1, 1, { celdas: [{ talleId: 901, colorId: null, stock: 0, antes: 9 }], quitar: [] })).rejects.toThrow('Se vendió');
  expect(stock(1)).toBe(4);
});
