// Preguntas frecuentes (en un celular de 375 px): agregar, ordenar con el teclado, borrar en dos toques y restaurar.
// Las preguntas se dejan como estaban al terminar.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, BASE, abrirNavegador, api, ingresarAlPanel, paginaNueva } from './comun.mjs';

let navegador, pagina, antes;
const CLAVES = ['contenido_preguntas_frecuentes'];
const sinErrores = () => assert.deepEqual(pagina.errores.splice(0), [], 'errores de JavaScript o del servidor');
const cookie = async () => (await pagina.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
const config = async () => (await api('GET', '/admin/configuracion', undefined, await cookie())).json;
const anchoDePantalla = () => pagina.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);

before(async () => {
  assert.ok(ADMIN.clave, 'falta la clave del admin de prueba en .env.e2e');
  navegador = await abrirNavegador();
  pagina = await paginaNueva(navegador, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  // La barra de herramientas de `astro dev` tapa la barra de guardado (en staging no existe).
  await pagina.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>astro-dev-toolbar{display:none!important}</style>')));
  await ingresarAlPanel(pagina);
  antes = await config();
});
after(async () => {
  const c = await cookie();
  for (const clave of CLAVES) if (antes && clave in antes) await api('PUT', `/admin/configuracion/${clave}`, { valor: antes[clave] }, c);
  await navegador?.close();
});

test('preguntas frecuentes: agregar, ordenar con el teclado, borrar en dos toques y restaurar', async () => {
  await pagina.goto(`${BASE}/admin/textos?t=contenido_preguntas_frecuentes`);
  assert.deepEqual(await anchoDePantalla(), [375, 375], 'la página es más ancha que la pantalla');
  const filas = pagina.locator('[data-preguntas] > li');
  const cuantas = await filas.count();
  assert.ok(cuantas > 1);
  const primera = await filas.first().locator('[data-titulo]').textContent();

  // Agregar una pregunta (se abre sola) y subirla al primer lugar con las flechas.
  await pagina.getByRole('button', { name: 'Agregar pregunta' }).click();
  const nueva = filas.last();
  await nueva.locator('input[name=pregunta]').fill('¿E2E pregunta?');
  await nueva.locator('textarea[name=respuesta]').fill('Primer párrafo.\n\nSegundo párrafo.');
  const asa = nueva.locator('[data-asa]');
  await asa.focus();
  for (let i = 0; i < cuantas; i++) await pagina.keyboard.press('ArrowUp');
  assert.equal(await filas.first().locator('[data-titulo]').textContent(), '¿E2E pregunta?');

  // Borrar la que era primera: un toque solo muestra «¿Borrar?».
  const vieja = filas.nth(1);
  await vieja.locator('summary').first().click();
  await vieja.getByLabel('Borrar la pregunta').click();
  assert.equal(await filas.count(), cuantas + 1, 'un toque no borra');
  await vieja.getByRole('button', { name: '¿Borrar?' }).click();
  assert.equal(await filas.count(), cuantas);

  await Promise.all([pagina.waitForURL(/t=contenido_preguntas_frecuentes&ok$/), pagina.getByRole('button', { name: 'Guardar', exact: true }).click()]);
  const guardadas = (await config()).contenido_preguntas_frecuentes;
  assert.equal(guardadas.length, cuantas);
  assert.deepEqual(guardadas[0], { pregunta: '¿E2E pregunta?', respuesta: 'Primer párrafo.\n\nSegundo párrafo.' });
  assert.ok(!guardadas.some((q) => q.pregunta === primera), 'la borrada no se guarda');

  // «Restaurar el original» viaja con su botón aunque lo mande la barra.
  await Promise.all([pagina.waitForNavigation(), pagina.getByRole('button', { name: 'Restaurar el original' }).click()]);
  assert.deepEqual((await config()).contenido_preguntas_frecuentes, []);
  assert.notEqual(await filas.first().locator('[data-titulo]').textContent(), '¿E2E pregunta?', 'vuelven las originales');
  sinErrores();
});
