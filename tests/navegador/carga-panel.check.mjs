// Carga rápida de punta a punta: una fila por foto, pegar una planilla, completar, el borrador que se retoma y la creación.
// Crea sus prendas y las borra al final. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
await p.setViewportSize({ width: 1440, height: 900 });
const captura = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const S = `E2E Carga ${Date.now().toString(36)}`;
const foto = (n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
const fila = (n) => p.locator('[data-fila]').nth(n);
try {
  await ingresarAlPanel(p);
  const { talles, colores } = await api('GET', '/opciones');
  const categoria = (await api('GET', '/categorias'))[0].nombre;
  const [t1, t2] = talles.map((t) => t.nombre);
  const [c1, c2] = colores.map((c) => c.nombre);
  await p.goto(`${BASE}/admin/productos/carga-rapida`);
  await fila(0).getByRole('textbox', { name: 'Nombre' }).waitFor();
  assert(await p.getByRole('switch').isChecked());

  // Dos fotos arman dos filas (la vacía del arranque se va); la planilla, con títulos en otro orden, suma dos más.
  await p.locator('[data-fila-por-foto]').setInputFiles([foto('a'), foto('b')]);
  await p.locator('[data-fila] > button img').nth(1).waitFor();
  assert.equal(await p.locator('[data-fila]').count(), 2);
  await p.getByRole('button', { name: 'Pegar desde una planilla' }).click();
  await p.locator('#pegar-texto').fill(`Precio\tNombre\tCosto\tCategoría\n18.000\t${S} pañuelo\t8000\t${categoria}\n52000\t${S} camisa\t\t${categoria}\n`);
  await p.getByRole('button', { name: 'Agregar las filas' }).click();
  await p.getByText('Se pegaron 2 filas.').waitFor();
  assert.match((await fila(2).innerText()).replace(/\s+/g, ' '), new RegExp(`${S} pañuelo .*\\$ 18\\.000 \\$ 8\\.000 .*Faltan 2`));

  // Una abierta por vez; se completa y la fila lo va mostrando.
  const completar = async (n, nombre, precio, costo) => {
    await fila(n).locator('[data-cabecera]').click();
    assert.equal(await p.locator('[data-cabecera][aria-expanded=true]').count(), 1);
    if (nombre) await fila(n).getByRole('textbox', { name: 'Nombre' }).fill(nombre);
    if (precio) {
      const combo = fila(n).getByRole('combobox', { name: 'Categoría' });
      await combo.fill(categoria);
      await fila(n).getByRole('option', { name: categoria }).first().click();
      await fila(n).getByRole('textbox', { name: 'Precio' }).fill(precio);
    }
    if (costo) await fila(n).getByRole('textbox', { name: 'Costo' }).fill(costo);
    for (const x of [t1, t2, c1]) await fila(n).locator('[data-variantes]').getByRole('button', { name: x, exact: true }).click();
    await fila(n).getByRole('textbox', { name: `Stock ${c1} ${t1}`, exact: true }).fill('3');
  };
  await completar(0, `${S} blusa`, '49000', '27000');
  await captura('CargaRapidaAbierta');
  assert.match((await fila(0).locator('[data-cabecera]').innerText()).replace(/\s+/g, ' '), new RegExp(`${S} blusa .*\\$ 49\\.000 \\$ 27\\.000 ${t1} ${t2} · ${c1} 3u Lista`));
  // Lo que no se ve en la fila: marca, peso y las fotos de cada color.
  await fila(0).getByText('Más fotos y datos').click();
  await fila(0).getByRole('textbox', { name: 'Peso en gramos' }).fill('250');
  await fila(0).locator(`[data-zona="${colores[0].id}"] input[type=file]`).setInputFiles(foto('color'));
  await fila(0).locator(`[data-zona="${colores[0].id}"] img`).waitFor();
  await captura('CargaRapidaMas');
  await completar(1, `${S} chaleco`, '58000');
  await completar(2);
  assert.match(await fila(2).locator('[data-cabecera]').innerText(), /Falta foto/);

  // Falta algo grave: no crea nada y abre la que está mal.
  await p.getByRole('button', { name: 'Crear 4 productos' }).click();
  await p.getByText('Faltan datos en 1 prenda').waitFor();
  assert.equal(await fila(3).locator('[data-cabecera]').getAttribute('aria-expanded'), 'true');
  await fila(3).locator('[data-variantes]').getByRole('button', { name: c2, exact: true }).click();
  await fila(3).getByRole('textbox', { name: `Stock ${c2} Única` }).fill('9');
  await fila(3).locator('[data-cabecera]').click();
  await p.getByText('Guardado recién').waitFor();
  await captura('CargaRapida');

  // Al volver, la carga sigue ahí.
  await p.waitForTimeout(700);
  await p.reload();
  await p.getByRole('button', { name: 'Continuar' }).click();
  await p.locator('[data-fila]').nth(3).waitFor();
  assert.match((await fila(3).innerText()).replace(/\s+/g, ' '), new RegExp(`${S} camisa .*9u`));
  await p.setViewportSize({ width: 390, height: 844 });
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'se desborda en el celular');
  await fila(0).locator('[data-cabecera]').click();
  await captura('cel-carga');
  await fila(0).locator('[data-cabecera]').click();
  await p.setViewportSize({ width: 1440, height: 900 });

  await p.getByRole('button', { name: 'Crear 4 productos' }).click();
  await p.waitForURL('**/admin/productos?ok', { timeout: 30000 });
  const creados = (await api('GET', `/productos?q=${encodeURIComponent(S)}`)).filter((x) => x.nombre.startsWith(S));
  assert.equal(creados.length, 4);
  const ver = async (n) => api('GET', `/productos/${creados.find((x) => x.nombre === `${S} ${n}`).id}`);
  const [blusa, panuelo, camisa] = [await ver('blusa'), await ver('pañuelo'), await ver('camisa')];
  assert.deepEqual([blusa.precioCentavos, blusa.precioCostoCentavos, blusa.pesoGramos, blusa.estado, blusa.imagenes.map((i) => i.colorId)], [4900000, 2700000, 250, 'publicado', [null, colores[0].id]]);
  assert.deepEqual(blusa.variantes.map((v) => v.stock).sort(), [0, 3]);
  assert.deepEqual([panuelo.precioCostoCentavos, panuelo.estado, panuelo.enTienda], [800000, 'borrador', 1], 'sin foto se crea, pero todavía no se ve');
  assert.deepEqual(camisa.variantes.map((v) => [v.talleId, v.colorId, v.stock]), [[null, colores[1].id, 9]]);
  assert.deepEqual(p.errores.filter((e) => !/40[049]|Transition was aborted/.test(e)), []);
  await p.goto(`${BASE}/admin/productos/carga-rapida`);
  await fila(0).waitFor();
  assert.equal(await p.locator('[data-retomar]').isVisible(), false, 'lo creado no queda pendiente');
  console.log('OK carga');
} catch (e) {
  await captura('error');
  throw e;
} finally {
  for (const x of await api('GET', `/productos?q=${encodeURIComponent(S)}`)) if (x.nombre.startsWith(S)) await pedir('DELETE', `/productos/${x.id}`);
  await nav.close();
}
