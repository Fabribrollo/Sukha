// Pantallas del punto de venta, de punta a punta en el navegador y contra la D1 local: abrir la caja, cobrar, ver la venta,
// anularla y cerrar. Borra lo que crea. FOTOS=carpeta guarda capturas para comparar con el lienzo.
import assert from 'node:assert/strict';
import { abrirNavegador, api, BASE, cookieAdmin, ingresarAlPanel, LOCAL, paginaNueva, sql } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const c = await cookieAdmin();
const cobro = (await api('GET', '/admin/local/cobro', undefined, c)).json;
assert.equal(cobro.caja, null, 'hay una caja abierta: cerrala antes de correr esta prueba');
const porProducto = Object.groupBy(cobro.prendas, (p) => p.producto_id);
// Una prenda con una sola variante y otra con varias, para probar la ventanita de talles.
const una = cobro.prendas.find((p) => porProducto[p.producto_id].length === 1 && p.stock >= 2 && p.precio_centavos > 0) ?? cobro.prendas.find((p) => p.stock >= 2 && p.precio_centavos > 0);
const varias = cobro.prendas.find((p) => p.producto_id !== una.producto_id && p.precio_centavos > 0 && p.stock > 0 && porProducto[p.producto_id].filter((x) => x.stock > 0).length > 1);

const nav = await abrirNavegador();
const pc = await paginaNueva(nav, { viewport: { width: 1440, height: 900 } });
const foto = async (p, n) => process.env.FOTOS && (await p.waitForLoadState('networkidle'), await p.evaluate(() => document.fonts.ready), p.screenshot({ path: `${process.env.FOTOS}/${n}.png` }));
const ancho = async (p) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${p.url()} se pasa de ancho`);
try {
  await ingresarAlPanel(pc);
  await pc.goto(`${BASE}/admin/cobrar`);
  assert.match(pc.url(), /\/admin\/caja\?cobrar$/, 'sin caja manda a abrirla');
  await foto(pc, 'CajaAbrir');
  await pc.fill('input[name=monto]', '40000');
  assert.equal(await pc.inputValue('input[name=monto]'), '$ 40.000');
  await pc.click('button:has-text("Abrir la caja")');
  await pc.waitForURL(`${BASE}/admin/cobrar`);
  await pc.waitForSelector('text=Escaneá o buscá una prenda');
  await foto(pc, 'Main');

  // Lector: código + Enter. Dos veces la misma.
  for (let i = 0; i < 2; i++) { await pc.keyboard.type(una.sku); await pc.keyboard.press('Enter'); }
  const venta = pc.locator('aside[aria-label=Venta]');
  await venta.getByText(una.nombre, { exact: true }).waitFor();
  await pc.keyboard.type('999999'); await pc.keyboard.press('Enter');
  await pc.getByText('No hay ninguna prenda con el código 999999').waitFor();
  await pc.fill('input[aria-label="Nombre, marca o código"]', varias.nombre);
  await foto(pc, 'CobrarBuscar');
  await pc.keyboard.press('Enter');
  const elegir = pc.locator('dialog[open] button:not([disabled])');
  await elegir.first().waitFor(); await foto(pc, 'elegir'); await elegir.first().click();
  await venta.getByText(varias.nombre, { exact: true }).waitFor();
  await venta.getByRole('button', { name: new RegExp(`^Descuento de ${una.nombre}`) }).click();
  await foto(pc, 'Cobrar');
  await venta.getByRole('group').getByText('10%', { exact: true }).click();
  await pc.keyboard.press('Escape');
  await venta.locator('button:text-is("5%")').click();
  // Al recargar no se pierde la venta.
  await pc.reload();
  await venta.getByText('− 10%').waitFor();
  await venta.getByRole('button', { name: 'Cobrar' }).click();
  await pc.getByText('¿Con cuánto paga?').waitFor();
  await pc.click('button:has-text("Justo") + button');
  await foto(pc, 'Cobro');
  await pc.fill('input[aria-label="Otro monto"]', '100');
  assert.equal(await pc.isDisabled('button:has-text("Confirmar el pago")'), true, 'con menos plata no se cobra');
  await pc.fill('input[aria-label="Otro monto"]', '');
  // Pago dividido: 1.000 en efectivo y el resto propuesto en el segundo medio.
  await pc.click('button:has-text("Dividir el pago")');
  const montos = pc.locator('input[aria-label^="Monto en"]');
  await montos.nth(0).fill('1000');
  await montos.nth(1).focus();
  await pc.getByText('Completo').waitFor();
  await foto(pc, 'dividir');
  await pc.click('button:has-text("Dividir el pago")');
  await pc.click('button:has-text("Justo") + button');
  await pc.click('button:has-text("Confirmar el pago")');
  await pc.getByText('Dale de vuelto').waitFor();
  await foto(pc, 'CobroListo');
  const [ticket] = await Promise.all([pc.context().waitForEvent('page'), pc.click('a:has-text("Imprimir ticket")')]);
  await ticket.getByText('No válido como factura').waitFor();
  if (process.env.FOTOS) await ticket.screenshot({ path: `${process.env.FOTOS}/ticket.png` });
  await ticket.close();
  await pc.click('button:has-text("Nueva venta")');
  await pc.waitForSelector('text=Escaneá o buscá una prenda');

  await pc.goto(`${BASE}/admin/caja`);
  await pc.click('summary:has-text("Salió plata")');
  await pc.locator('details[open] input[name=monto]').fill('500');
  await pc.locator('details[open] input[name=concepto]').fill('Bolsas');
  await pc.click('details[open] button');
  await pc.getByText('Bolsas', { exact: true }).waitFor();
  await foto(pc, 'Caja'); await ancho(pc);
  await pc.goto(`${BASE}/admin/ventas-local`);
  await pc.getByRole('heading', { name: 'Venta 0001' }).waitFor();
  await foto(pc, 'VentasLocal'); await ancho(pc);
  await pc.goto(`${BASE}/admin/ventas-local?q=nada-que-ver`);
  await pc.getByText('Ninguna venta coincide').waitFor();
  await pc.goto(`${BASE}/admin/ventas-local`);
  await pc.click('summary:has-text("Anular la venta")');
  await pc.fill('input[name=motivo]', 'Prueba');
  await pc.click('button:has-text("Confirmar la anulación")');
  await pc.getByText(/Anulada el/).waitFor();

  await pc.goto(`${BASE}/admin/caja/cerrar`);
  await pc.fill('input[name=b20000]', '1'); await pc.fill('input[name=b10000]', '1'); await pc.fill('input[name=b2000]', '4');
  await pc.getByText('Faltan', { exact: true }).waitFor();
  await foto(pc, 'Cierre'); await ancho(pc);
  await pc.fill('input[name=b1000]', '1'); await pc.fill('input[name=b500]', '1');
  await pc.getByText('Está justa').waitFor();
  await pc.fill('input[name=dejado]', '20000');
  await pc.click('button:has-text("Cerrar la caja")');
  await pc.waitForURL(`${BASE}/admin/caja/cierres`);
  await pc.getByText('Justa', { exact: true }).waitFor();
  await foto(pc, 'Cierres'); await ancho(pc);
  await pc.goto(`${BASE}/admin/caja`);
  assert.equal((await pc.inputValue('input[name=monto]')).replace(/\s/, ' '), '$ 20.000', 'propone lo que quedó');

  const cel = await paginaNueva(nav, { viewport: { width: 390, height: 844 }, storageState: await pc.context().storageState() });
  for (const [r, n] of [['mas', 'Mas'], ['caja', 'cel-caja'], ['caja/cierres', 'cel-cierres'], ['ventas-local', 'cel-ventas-local']]) {
    await cel.goto(`${BASE}/admin/${r}`); await foto(cel, n); await ancho(cel);
  }
  assert.deepEqual([...pc.errores, ...cel.errores], []);
  console.log('OK');
} catch (e) {
  if (process.env.FOTOS) await pc.screenshot({ path: `${process.env.FOTOS}/error.png` });
  throw e;
} finally {
  await nav.close();
  const abierta = "(SELECT id FROM caja WHERE abierta_en >= datetime('now', '-15 minutes') OR abierta_en >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-15 minutes'))";
  const ventas = `(SELECT id FROM venta_local WHERE caja_id IN ${abierta})`;
  sql([
    ...[una, varias].map((p) => `UPDATE variante SET stock = ${p.stock} WHERE id = ${p.id}`),
    `DELETE FROM movimiento_stock WHERE venta_local_id IN ${ventas}`, `DELETE FROM venta_local_pago WHERE venta_id IN ${ventas}`, `DELETE FROM venta_local_item WHERE venta_id IN ${ventas}`,
    `DELETE FROM venta_local WHERE id IN ${ventas}`, `DELETE FROM movimiento_caja WHERE caja_id IN ${abierta}`, `DELETE FROM caja WHERE id IN ${abierta}`,
  ].join('; '));
}
