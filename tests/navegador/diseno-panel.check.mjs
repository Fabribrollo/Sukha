// Diseño de la tienda: Portada, Menú, Textos y legales y Links. Trabaja sobre borradores y los descarta; deja el texto y los links como estaban.
// Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
p.setDefaultTimeout(20000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = async (n) => { if (process.env.FOTOS) { await p.waitForTimeout(600); await p.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); } };
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `nada se sale de la pantalla (${p.url()})`);
const filas = p.locator('[data-secciones] > li');
const guardado = () => p.waitForFunction(() => /Guardado en el borrador/.test(document.querySelector('[data-mensaje]')?.textContent ?? ''));
const descartar = async () => { await p.locator('[data-descartar]').click(); await p.locator('dialog[open] button.btn-primario').click(); await p.locator('[data-estado-publicada]').waitFor(); await filas.first().waitFor(); };
const S = `E2E ${Date.now().toString(36)}`;
let textoAntes;
try {
  await escritorio();
  await ingresarAlPanel(p);
  // Si quedó un borrador de otra corrida, se empieza limpio.
  await pedir('DELETE', '/portada/borrador'); await pedir('DELETE', '/cabecera/borrador');

  // ── Portada: agregar, editar, ocultar, deshacer y descartar
  await p.goto(`${BASE}/admin/portada`);
  await filas.first().waitFor();
  const cuantas = await filas.count();
  await p.frameLocator('[data-vista]').locator('main').first().waitFor();
  await filas.first().click();
  await p.locator('[data-panel]').waitFor();
  await captura('portada-1');
  await p.getByRole('button', { name: 'Agregar sección' }).click();
  await captura('portada-tipos');
  await p.locator('[data-tipos] [data-tipo=coleccion]').click();
  await p.waitForFunction((n) => document.querySelectorAll('[data-secciones] > li').length === n + 1, cuantas);
  await p.locator('[data-campos] [data-f=titulo]').fill(S);
  await guardado();
  assert.equal(await filas.last().locator('[data-nombre]').innerText(), S);
  await captura('Pagina');
  await filas.last().locator('[data-ojo]').click();
  assert(await filas.last().locator('[data-ojo-cerrado]').isVisible());
  await p.locator('[data-deshacer]').click();
  assert(await filas.last().locator('[data-ojo-abierto]').isVisible(), 'deshacer la vuelve a mostrar');
  await p.locator('[data-ancho=celular]').click();
  assert.equal(await p.locator('[data-vista]').evaluate((v) => v.style.width), '390px');
  await descartar();
  assert.equal(await filas.count(), cuantas);
  // Todos los tipos abren sus campos sin salirse.
  for (let i = 0; i < cuantas; i++) { await filas.nth(i).click(); await sinDesborde(); }
  await celular();
  await p.reload(); await filas.first().waitFor(); await sinDesborde(); await captura('cel-portada');
  await filas.nth(1).click(); await captura('cel-portada-campos');
  await p.locator('[data-cerrar]:visible').click();
  await p.getByRole('button', { name: 'Vista previa' }).click();
  await p.locator('[data-vista]').waitFor(); await sinDesborde(); await captura('cel-portada-vista');

  // ── Menú: sacar y volver a agregar una subcategoría
  await escritorio();
  await p.goto(`${BASE}/admin/cabecera`);
  await filas.first().waitFor();
  const conHijas = filas.filter({ hasText: /subcategor/ }).first();
  await conHijas.click();
  const subs = p.locator('[data-orden=subcategorias] > li');
  await subs.first().waitFor();
  await captura('MenuTienda');
  const n = await subs.count();
  if (n > 1) {
    const slug = await subs.last().locator('[data-sub]').getAttribute('data-sub');
    await subs.last().locator('[data-sub]').click();
    await p.waitForFunction((x) => document.querySelectorAll('[data-orden=subcategorias] > li').length === x, n - 1);
    await p.locator('[data-sub-mas]').selectOption(slug);
    await p.waitForFunction((x) => document.querySelectorAll('[data-orden=subcategorias] > li').length === x, n);
    // Ordenar con el teclado desde el asa: la última pasa a ser la anteúltima.
    await subs.last().locator('[data-asa]').press('ArrowUp');
    await p.waitForFunction(([s, x]) => document.querySelectorAll('[data-orden=subcategorias] > li')[x - 2]?.querySelector(`[data-sub="${s}"]`), [slug, n]);
    await guardado();
    await descartar();
  }
  // El tope son 14 entradas: si el menú está lleno se hace lugar (se descarta después).
  if ((await filas.count()) >= 14) { await filas.last().click(); await p.locator('[data-borrar]').click(); await p.locator('dialog[open] button.btn-primario').click(); await p.waitForFunction(() => document.querySelectorAll('[data-secciones] > li').length < 14); }
  await p.getByRole('button', { name: 'Agregar al menú' }).click();
  await p.locator('[data-tipos] [data-tipo=enlace]').click();
  await p.locator('[data-campos] input[data-c$=".texto"]').fill(S);
  await guardado();
  await descartar();
  await celular(); await p.reload(); await filas.first().waitFor(); await sinDesborde(); await captura('cel-menu');

  // ── Textos: formato, guardar y verlo en la tienda
  await escritorio();
  await p.goto(`${BASE}/admin/textos`);
  await captura('Textos');
  const clave = await p.locator('form[data-pendiente] [name=clave]').inputValue();
  textoAntes = { clave, valor: (await api('GET', '/configuracion'))[clave] ?? '' };
  const area = p.locator('textarea[name=texto]');
  await area.fill(`Hola ${S}`);
  await area.evaluate((a) => a.setSelectionRange(0, 4));
  await p.getByRole('button', { name: 'Negrita' }).click();
  assert.equal(await area.inputValue(), `**Hola** ${S}`);
  await area.press('Control+End');
  await p.getByRole('button', { name: 'Cursiva' }).click();
  assert.equal(await area.inputValue(), `**Hola** ${S}*texto*`);
  await area.press('Control+End');
  await area.pressSequentially('\n\nuno');
  await p.getByRole('button', { name: 'Lista' }).click();
  assert.match(await area.inputValue(), /\n\n- uno$/);
  await p.getByRole('button', { name: 'Guardar', exact: true }).first().click();
  await p.waitForURL(/ok/);
  const ruta = await p.getByRole('link', { name: 'Ver en la tienda' }).getAttribute('href');
  const html = await (await p.request.get(`${BASE}${ruta}`)).text();
  assert.match(html, /<em[^>]*>texto<\/em>/); assert.match(html, /<strong[^>]*>Hola<\/strong>/); assert.match(html, /<li[^>]*>uno<\/li>/);
  await p.getByRole('button', { name: 'Insertar un dato de la tienda' }).click();
  await captura('textos-datos');
  await p.locator('#datos [data-variable]').first().click();
  assert.match(await area.inputValue(), /\{\{[a-z_]+\}\}/);
  await p.getByRole('button', { name: 'Restaurar el original' }).click();
  await p.waitForFunction(() => !document.querySelector('[value=restaurar]'));
  await p.goto(`${BASE}/admin/textos?t=contenido_preguntas_frecuentes`); await sinDesborde(); await captura('textos-preguntas');
  await celular(); await p.reload(); await sinDesborde(); await captura('cel-textos');

  // ── Links: agregar, ocultar (se guarda solo) y borrar
  await escritorio();
  await p.goto(`${BASE}/admin/links`);
  await p.getByRole('button', { name: 'Nuevo link' }).click();
  await p.locator('#alta-link [name=titulo]').fill(S);
  await p.locator('#alta-link [name=url]').fill('https://example.com');
  await p.locator('#alta-link form button.btn-primario').click();
  await p.waitForURL(/ok/);
  await p.frameLocator('[data-vista]').getByText(S).waitFor();
  await captura('Links');
  await p.getByLabel(`Mostrar ${S}`).click();
  await p.locator('li', { hasText: S }).getByText('Oculto').waitFor();
  await p.frameLocator('[data-vista]').getByText(S).waitFor({ state: 'detached' });
  await celular(); await p.reload(); await sinDesborde(); await captura('cel-links');
  console.log('Diseño de la tienda: bien');
} finally {
  await pedir('DELETE', '/portada/borrador'); await pedir('DELETE', '/cabecera/borrador');
  if (textoAntes) await pedir('PUT', `/configuracion/${textoAntes.clave}`, { valor: textoAntes.valor });
  const { links } = await (await pedir('GET', '/links')).json();
  for (const l of links.filter((x) => x.titulo.startsWith('E2E'))) await pedir('DELETE', `/links/${l.id}`);
  await nav.close();
}
