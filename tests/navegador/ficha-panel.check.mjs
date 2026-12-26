// Ficha de producto de punta a punta: todo se guarda junto con «Guardar», la tabla de variantes, la oferta, la ganancia y la
// publicación. Crea su propia prenda y la borra al final. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
await p.setViewportSize({ width: 1440, height: 900 });
const captura = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const NOMBRE = `E2E Ficha ${Date.now()}`;
const guardar = (visible = 'button[data-guardar]:visible') => Promise.all([p.waitForNavigation(), p.locator(visible).click()]);
let id;
try {
  await ingresarAlPanel(p);
  const { talles, colores } = await api('GET', '/opciones');
  const [categoria] = await api('GET', '/categorias');
  id = (await api('POST', '/productos', { nombre: NOMBRE, categoriaId: categoria.id, precioCentavos: 1850000, materialIds: [], coleccionIds: [] })).id;
  const ver = () => api('GET', `/productos/${id}`);
  await p.goto(`${BASE}/admin/productos/${id}`);
  await p.getByText('Todavía no se ve: falta una foto y stock').waitFor();
  const celda = (c, t) => p.getByRole('textbox', { name: `Stock ${c} ${t}`, exact: true });
  const chip = (n) => p.locator('[data-isla]').getByRole('button', { name: n, exact: true });
  const [t1, t2, t3] = talles.map((t) => t.nombre);
  const [c1, c2] = colores.map((c) => c.nombre);

  // La tabla: tres talles y dos colores; sacar un talle y volver a ponerlo recupera lo escrito.
  for (const n of [t1, t2, t3, c1, c2]) await chip(n).click();
  await celda(c1, t1).fill('4');
  await celda(c1, t2).fill('3');
  await celda(c2, t1).fill('1');
  await chip(t2).click();
  assert.equal(await celda(c1, t2).count(), 0);
  await chip(t2).click();
  assert.equal(await celda(c1, t2).inputValue(), '3');
  await p.getByText('8u', { exact: true }).waitFor();
  await captura('ProductoAbierto');

  // Todo lo demás, y un solo Guardar.
  await p.locator('#nombre').fill(`${NOMBRE} nueva`);
  await p.locator('#precio').fill('48000');
  assert.equal(await p.locator('#precio').inputValue(), '$ 48.000');
  await p.locator('input[name=costo]').fill('26000');
  await p.getByRole('button', { name: 'Agregar precio de oferta' }).click();
  await p.locator('#oferta').fill('40000');
  assert.match((await p.locator('[data-ganas]').innerText()).replace(/\s+/g, ' '), /Ganás \$ 14\.000/);
  await p.getByText('Descripción y cuidados').click();
  await p.locator('textarea[name=descripcion]').fill('Amplia y fresca.');
  // La dirección de otro producto: se guarda el resto, avisa cuál falló y no borra lo escrito.
  const otro = (await api('GET', '/productos')).find((x) => x.id !== id);
  await p.getByText('Cómo se ve en Google').click();
  await p.locator('input[name=slug]').fill(otro.slug);
  await p.getByRole('link', { name: 'Volver a Productos' }).click();
  await p.getByRole('button', { name: 'Cancelar' }).click();
  await p.locator('button[data-guardar]:visible').click();
  await p.getByText(/^Google: /).waitFor();
  await p.getByRole('button', { name: 'Entendido' }).click();
  assert.equal(await p.locator('input[name=slug]').inputValue(), otro.slug);
  await p.locator('input[name=slug]').fill(`e2e-ficha-${id}`);
  await guardar();
  let f = await ver();
  assert.deepEqual([f.nombre, f.precioCentavos, f.precioOfertaCentavos, f.precioCostoCentavos, f.descripcion, f.slug], [`${NOMBRE} nueva`, 4800000, 4000000, 2600000, 'Amplia y fresca.', `e2e-ficha-${id}`]);
  assert.equal(f.variantes.length, 6, 'cada combinación una sola vez');
  assert.equal(f.variantes.reduce((n, v) => n + v.stock, 0), 8);

  // La foto: se recorta, se sube, y recién con foto y stock se puede publicar.
  await p.getByText('Todavía no se ve: falta una foto', { exact: true }).waitFor();
  await p.locator('form[data-subida] input[type=file]').setInputFiles({ name: 'e2e.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
  await Promise.all([p.waitForNavigation(), p.getByRole('button', { name: 'Usar completa' }).click()]);
  await p.getByRole('combobox', { name: 'Color de la foto 1' }).selectOption({ label: c1 });
  await guardar();
  f = await ver();
  assert.equal(f.imagenes[0].colorId, colores[0].id);
  await p.getByRole('button', { name: 'Publicar' }).click();
  await p.getByRole('link', { name: 'Ver en la tienda' }).waitFor();
  assert.equal((await ver()).estado, 'publicado');
  await p.waitForLoadState('networkidle');
  await captura('ProductoPc');

  // Sin cambios al volver a lo mismo; sacar un talle borra sus variantes; el interruptor la deja solo en el local.
  await celda(c1, t1).fill('9');
  await celda(c1, t1).fill('4');
  await p.waitForTimeout(50);
  assert.equal(await p.locator('[data-barra-guardado]').getAttribute('hidden'), '', 'volver a lo guardado no es un cambio');
  await p.getByRole('button', { name: 'Talles y colores' }).click();
  await chip(t3).click();
  await p.getByRole('switch', { name: 'Vender en la tienda online' }).uncheck();
  await p.getByRole('button', { name: 'Sacar la oferta' }).click();
  await guardar();
  f = await ver();
  assert.deepEqual([f.enTienda, f.precioOfertaCentavos, f.variantes.length], [0, null, 4]);
  await p.getByRole('switch', { name: 'Vender en la tienda online' }).check();
  await guardar();
  assert.deepEqual([(await ver()).enTienda, (await ver()).estado], [1, 'publicado']);

  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${BASE}/admin/productos/${id}`);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'se desborda en el celular');
  await captura('cel-producto');
  await p.evaluate(() => scrollTo(0, 9999));
  await captura('cel-producto2');
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(`${BASE}/admin/productos/${id}`);
  // Borrar una foto pide confirmar.
  await p.locator('.ficha-foto').first().hover();
  await p.getByLabel('Borrar la foto 1').click();
  await p.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal((await ver()).imagenes.length, 1);
  await p.locator('.ficha-foto').first().hover();
  await p.getByLabel('Borrar la foto 1').click();
  await Promise.all([p.waitForNavigation(), p.getByRole('button', { name: 'Confirmar' }).click()]);
  assert.equal((await ver()).imagenes.length, 0);
  await p.locator('summary[aria-label="Más acciones"]:visible').click();
  await p.locator('button.menu-accion:visible', { hasText: 'Borrar' }).click();
  await p.getByRole('button', { name: 'Confirmar' }).click();
  await p.waitForURL('**/admin/productos?ok');
  assert.equal((await pedir('GET', `/productos/${id}`)).status(), 404);
  id = null;
  assert.deepEqual(p.errores.filter((e) => !/40[049]|Transition was aborted/.test(e)), []);
  console.log('OK ficha');
} catch (e) {
  await captura('error');
  throw e;
} finally {
  if (id) await pedir('DELETE', `/productos/${id}`);
  await nav.close();
}
