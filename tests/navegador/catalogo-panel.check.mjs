// Categorías, Colecciones y Talles y colores: alta, edición, orden, elegir prendas y borrar.
// Crea lo suyo y lo borra al final. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
p.setDefaultTimeout(10000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const S = `E2E ${Date.now().toString(36)}`;
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nada se sale de la pantalla');
try {
  await escritorio();
  await ingresarAlPanel(p);

  // ── Categorías
  await p.goto(`${BASE}/admin/categorias`);
  await captura('Categorias');
  await p.locator('.btn-primario[data-alta="alta-categoria"]').click();
  await p.locator('#alta-categoria [name=nombre]').fill(`${S} cat`);
  await p.locator('#alta-categoria').getByRole('button', { name: 'Crear categoría' }).click();
  await p.waitForURL('**/admin/categorias?ok');
  const item = p.locator('li[data-id]').filter({ hasText: `${S} cat` });
  assert.match(await item.innerText(), /0 prendas/);
  // El orden, con el teclado; «Agregar» queda siempre al final.
  const antes = await p.locator('li[data-id] h3').allInnerTexts();
  await item.locator('[data-asa]').focus();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowLeft');
  await p.getByText('Orden guardado.').waitFor();
  assert.equal(await p.locator('[data-orden-categorias] > li').last().innerText(), 'Agregar');
  await p.reload();
  assert.equal((await p.locator('li[data-id] h3').allInnerTexts()).indexOf(`${S} cat`), antes.length - 2);
  // Con el mouse vuelve al final.
  const [asa, fijo] = [await item.locator('[data-asa]').boundingBox(), await p.locator('[data-fijo]').boundingBox()];
  await p.mouse.move(asa.x + 18, asa.y + 18);
  await p.mouse.down();
  await p.mouse.move(asa.x + 60, asa.y + 30, { steps: 5 });
  await p.mouse.move(fijo.x + 100, fijo.y + 100, { steps: 25 });
  await p.waitForTimeout(400);
  await p.mouse.up();
  assert.equal(await p.locator('[data-orden-categorias] > li').last().innerText(), 'Agregar');
  // Ocultarla y sumarle una subcategoría.
  await item.locator('[data-editar]').click();
  await p.locator('#editar-categoria [role=switch], #editar-categoria [name=activa]').first().setChecked(false, { force: true });
  await p.locator('#editar-categoria').getByRole('button', { name: 'Guardar' }).click();
  await p.waitForURL('**/admin/categorias?ok');
  await item.getByText('Oculta', { exact: true }).waitFor();
  await item.locator('[data-subcategorias]').click();
  await p.waitForURL(/padre=\d+/);
  await p.locator('[data-fijo] button').click();
  await p.locator('#alta-categoria [name=nombre]').fill(`${S} sub`);
  await p.locator('#alta-categoria').getByRole('button', { name: 'Crear categoría' }).click();
  await p.locator('li[data-id]').filter({ hasText: `${S} sub` }).waitFor();
  await captura('subcategorias');
  await p.getByRole('link', { name: 'Volver a Categorías' }).click();
  assert.match(await item.innerText(), /1 subcategoría\b/);
  await celular(); await sinDesborde(); await captura('cel-categorias'); await escritorio();

  // ── Colecciones
  const prendas = (await api('GET', '/productos')).slice(0, 5);
  await p.goto(`${BASE}/admin/colecciones`);
  await p.locator('[data-alta="alta-coleccion"]').click();
  await p.locator('#alta-coleccion [name=nombre]').fill(`${S} col`);
  await p.locator('#alta-coleccion').getByRole('button', { name: 'Crear colección' }).click();
  await p.waitForURL('**/admin/colecciones?ok');
  const col = p.locator('li[id^=coleccion-]').filter({ hasText: `${S} col` });
  const elegir = p.locator('#elegir-prendas');
  const tildar = (x) => elegir.locator(`li[data-id="${x.id}"] label`).click();
  await col.getByRole('button', { name: 'Elegir prendas' }).click();
  await tildar(prendas[1]); await tildar(prendas[3]);
  await elegir.getByText('2 elegidas').waitFor();
  await elegir.getByRole('button', { name: 'Guardar' }).click();
  await col.getByText('2 prendas').waitFor();
  // Al volver a entrar están tildadas y primero; sacar una y sumar otra.
  await col.getByRole('button', { name: 'Elegir prendas' }).click();
  const primeras = await elegir.locator('[data-productos] > li').evaluateAll((l) => l.slice(0, 2).map((x) => Number(x.dataset.id)));
  assert.deepEqual(primeras.sort(), [prendas[1].id, prendas[3].id].sort());
  await captura('elegir-prendas');
  await tildar(prendas[1]); await tildar(prendas[0]); await tildar(prendas[4]);
  await elegir.getByRole('button', { name: 'Guardar' }).click();
  await col.getByText('3 prendas').waitFor();
  const guardada = (await api('GET', '/colecciones')).find((c) => c.nombre === `${S} col`);
  assert.deepEqual(guardada.productoIds.sort(), [prendas[0].id, prendas[3].id, prendas[4].id].sort());
  await p.waitForTimeout(600);
  await captura('Colecciones');
  await celular(); await sinDesborde(); await captura('cel-colecciones'); await escritorio();
  await col.getByRole('button', { name: /^Editar/ }).click();
  const editar = p.locator('#editar-coleccion');
  assert.match(await editar.getByRole('link', { name: 'Buscadores y redes' }).getAttribute('href'), new RegExp(`/coleccion/${guardada.id}$`));
  await editar.locator('[name=activa]').setChecked(false, { force: true });
  await editar.getByRole('button', { name: 'Guardar' }).click();
  await col.getByText('Oculta', { exact: true }).waitFor();
  await col.getByRole('button', { name: /^Editar/ }).click();
  await editar.getByRole('button', { name: 'Borrar' }).click();
  await p.locator('dialog[open]').last().getByRole('button', { name: /Borrar|Aceptar|Confirmar/ }).last().click();
  await col.waitFor({ state: 'detached' });

  // ── Talles y colores: el orden va y vuelve
  await p.goto(`${BASE}/admin/opciones`);
  await captura('Talles');
  const colores = p.locator('ul[data-orden$="colores/orden"] li');
  const nombres = await colores.locator('[data-nombre]').allInnerTexts();
  for (const tecla of ['ArrowDown', 'ArrowUp']) {
    await colores.filter({ hasText: nombres[0] }).first().locator('[data-asa]').focus();
    const [r] = await Promise.all([p.waitForResponse((r) => r.url().endsWith('/colores/orden')), p.keyboard.press(tecla)]);
    assert(r.ok());
  }
  await p.reload();
  assert.deepEqual(await colores.locator('[data-nombre]').allInnerTexts(), nombres);
  await colores.first().getByRole('button', { name: /^Editar/ }).click();
  assert.equal(await p.locator('#editar-color [name=nombre]').inputValue(), nombres[0]);
  await p.locator('#editar-color [data-cerrar]').click();
  await celular(); await sinDesborde(); await captura('cel-talles');
  assert.deepEqual(p.errores.filter((e) => !/40[049]|Transition was aborted/.test(e)), []);
  console.log('OK catálogo');
} catch (e) {
  await captura('error');
  throw e;
} finally {
  for (const c of await api('GET', '/colecciones')) if (c.nombre.startsWith(S)) await pedir('DELETE', `/colecciones/${c.id}`);
  for (const c of (await api('GET', '/categorias')).filter((c) => c.nombre.startsWith(S)).sort((a, b) => (b.padreId ?? 0) - (a.padreId ?? 0))) await pedir('DELETE', `/categorias/${c.id}`);
  await nav.close();
}
