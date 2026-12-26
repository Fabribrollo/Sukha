// Productos (lista), Stock, Llegó mercadería, Movimientos y Etiquetas, de punta a punta. Crea su propia prenda y la borra al
// final. Solo contra la base local. FOTOS=carpeta guarda una captura de cada pantalla.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
await p.setViewportSize({ width: 1440, height: 900 });
const foto = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const api = async (metodo, ruta, data) => {
  const r = await p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
  assert(r.ok(), `${metodo} ${ruta}: ${r.status()} ${await r.text()}`);
  return r.json();
};
const NOMBRE = `E2E Stock ${Date.now()}`;
let id;
try {
  await ingresarAlPanel(p);
  const opciones = await api('GET', '/opciones');
  const [categoria] = await api('GET', '/categorias');
  id = (await api('POST', '/productos', { nombre: NOMBRE, categoriaId: categoria.id, precioCentavos: 1500000, materialIds: [], coleccionIds: [] })).id;
  for (const t of opciones.talles.slice(0, 2)) await api('POST', `/productos/${id}/variantes`, { talleId: t.id, colorId: null, stock: 0 });
  const variantes = async () => (await api('GET', `/stock?producto=${id}`)).variantes;
  const [a, b] = await variantes();
  assert.match(a.sku, /^\d{6}$/);

  // Llegó mercadería: la A con el lector (dos veces) y la B buscada por nombre.
  await p.goto(`${BASE}/admin/stock`);
  await p.waitForLoadState('networkidle');
  await foto('Stock');
  await p.getByRole('link', { name: 'Llegó mercadería' }).click();
  const buscador = p.getByRole('textbox', { name: 'Escaneá la etiqueta o buscá la prenda' });
  for (const _ of [1, 2]) { await buscador.fill(a.sku); await buscador.press('Enter'); await p.waitForFunction(() => !document.querySelector('[data-isla] form input').value); }
  await buscador.fill(NOMBRE);
  await p.getByRole('button', { name: new RegExp(`^${NOMBRE} *${b.talle}\\b`) }).click();
  await p.getByRole('textbox', { name: new RegExp(`Cantidad de ${NOMBRE} ${b.talle}`) }).fill('4');
  await p.getByLabel('Distribuidor').fill('E2E Distribuidora');
  await p.getByText('Imprimir 6 etiquetas').waitFor();
  await foto('Ingreso');
  await p.evaluate(() => { window.print = () => {}; });
  await p.context().addInitScript(() => { window.print = () => {}; });
  await p.getByRole('button', { name: 'Sumar al stock' }).click();
  await p.waitForURL('**/etiquetas/imprimir**');
  assert.equal(await p.locator('.hoja').count(), 6);
  assert.deepEqual((await variantes()).map((v) => v.stock).sort(), [2, 4]);
  const afuera = await p.locator('.hoja').first().evaluate((h) => { const r = h.getBoundingClientRect(); return [...h.children].filter((e) => { const x = e.getBoundingClientRect(); return x.bottom > r.bottom + 0.5 || x.right > r.right + 0.5; }).map((e) => e.className); });
  assert.deepEqual(afuera, [], 'algo se sale de la etiqueta');
  const pdf = (await p.pdf({ preferCSSPageSize: true, printBackground: false })).toString('latin1');
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g).length, 6, 'una página por etiqueta');
  const [, w, h] = pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert(Math.abs((w * 25.4) / 72 - 40) < 0.5 && Math.abs((h * 25.4) / 72 - 30) < 0.5, `la página mide ${w} × ${h} pt`);

  // Etiquetas generales: lo último que llegó, y elegir a mano sin el precio.
  await p.goto(`${BASE}/admin/etiquetas`);
  await p.getByRole('link', { name: /^Imprimir \d+ etiquetas/ }).waitFor();
  await foto('Etiquetas');
  await p.getByRole('radio', { name: /Elegir prendas/ }).click();
  await p.getByRole('textbox', { name: 'Buscá la prenda' }).fill(a.sku);
  await p.getByRole('button', { name: /Una más: etiquetas de E2E/ }).click();
  await p.getByRole('switch', { name: 'Mostrar el precio' }).click();
  assert.match(await p.getByRole('link', { name: 'Imprimir 1 etiqueta' }).getAttribute('href'), new RegExp(`i=${a.id}:1&precio=no$`));
  await p.goto(`${BASE}/admin/productos/${id}/etiquetas`);
  await p.getByRole('link', { name: 'Imprimir todo el stock' }).waitFor();
  await foto('EtiquetasProducto');

  // Stock: restar con el botón y escribir la cantidad, que se guardan solos.
  await p.goto(`${BASE}/admin/stock?q=${a.sku}`);
  const campo = p.getByRole('textbox', { name: `Hay de ${NOMBRE} ${a.talle}` });
  const guardar = () => p.waitForResponse((r) => r.url().includes(`/variantes/${a.id}/stock`) && r.ok());
  let listo = guardar();
  await p.getByRole('button', { name: /Restar una/ }).click();
  await p.getByRole('button', { name: /Restar una/ }).click();
  await listo;
  assert.equal(await campo.inputValue(), '0');
  assert.equal(await campo.getAttribute('data-nivel'), 'cero');
  listo = guardar();
  await campo.fill('7');
  await campo.press('Tab');
  await listo;
  assert.equal((await variantes()).find((v) => v.id === a.id).stock, 7);

  await p.goto(`${BASE}/admin/stock/movimientos?q=${encodeURIComponent(NOMBRE)}`);
  const cuantos = () => p.locator('.lista-fila').count();
  assert.equal(await cuantos(), 4);
  await foto('Movimientos');
  await p.getByRole('link', { name: 'Llegó', exact: true }).click();
  await p.waitForURL('**ver=llego**');
  assert.equal(await cuantos(), 2);
  await p.getByText('E2E Distribuidora').first().waitFor();
  const csv = await p.request.get(BASE + (await p.getByRole('link', { name: 'Exportar' }).getAttribute('href')));
  assert.match(await csv.text(), /Llegó mercadería/);

  // Productos: buscar por código, filtrar, elegir y pasar a «solo en el local».
  await p.goto(`${BASE}/admin/productos`);
  await p.waitForLoadState('networkidle');
  await foto('ProductosPc');
  await p.getByRole('searchbox', { name: 'Nombre o código' }).fill(a.sku);
  await p.keyboard.press('Enter');
  await p.waitForURL('**q=**');
  assert.equal(await cuantos(), 1);
  await p.getByRole('checkbox', { name: `Elegir ${NOMBRE}` }).check();
  await p.getByRole('button', { name: 'Solo en el local' }).click();
  await p.getByText('Solo local').first().waitFor();
  assert.equal((await api('GET', `/productos/${id}`)).enTienda, 0);
  await p.getByLabel(`Más acciones de ${NOMBRE}`).click();
  await foto('ProductosMenu');
  await p.getByRole('button', { name: 'Borrar' }).click();
  await p.getByRole('button', { name: 'Confirmar' }).click();
  await p.waitForURL('**?ok');
  id = null;
  for (const ruta of ['productos', 'stock', 'stock/ingreso', 'stock/movimientos', 'etiquetas']) {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`${BASE}/admin/${ruta}`);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${ruta} se desborda en el celular`);
    await foto(`cel-${ruta.replace('/', '-')}`);
  }
  assert.deepEqual(p.errores.filter((e) => !/404|Transition was aborted/.test(e)), []);
  console.log('OK stock y productos');
} finally {
  if (id) await api('DELETE', `/productos/${id}`).catch((e) => console.error(e.message));
  await nav.close();
}
