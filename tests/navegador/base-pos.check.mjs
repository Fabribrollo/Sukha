// Interruptor «Mostrar en la tienda online», costo y código de 6 dígitos, de punta a punta. Solo local.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
const guardar = () => p.evaluate(() => document.querySelector('input[name=enTienda]').form.requestSubmit());
try {
  await ingresarAlPanel(p);
  await p.goto(`${BASE}/admin/productos?estado=publicado`);
  const href = await p.locator('a[href^="/admin/productos/"]').evaluateAll((l) => l.map((a) => a.getAttribute('href')).find((h) => /\/\d+$/.test(h)));
  await p.goto(BASE + href);
  const slug = await p.inputValue('input[name=slug]');
  // La página se guarda 30 s en caché: la consulta distinta la saltea.
  let vuelta = 0;
  const web = async () => (await p.request.get(`${BASE}/producto/${slug}?prueba=${Date.now()}-${vuelta++}`)).status();
  const costoAntes = await p.inputValue('input[name=costo]');
  assert.equal(await web(), 200);
  try {
    await p.locator('input[name=enTienda]').uncheck();
    await p.fill('input[name=costo]', '6.500,50');
    await Promise.all([p.waitForNavigation(), guardar()]);
    await p.goto(BASE + href);
    assert.equal(await p.locator('input[name=enTienda]').isChecked(), false);
    assert.match(await p.inputValue('input[name=costo]'), /6\.?500,50?/);
    assert(await p.getByText('Solo en el local', { exact: true }).isVisible());
    assert.equal(await p.getByText('Publicado', { exact: true }).count(), 0);
    if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA });
    assert.equal(await web(), 404);
    assert.equal((await p.request.get(`${BASE}/api/catalogo/productos/${slug}`)).status(), 404);
  } finally {
    await p.goto(BASE + href);
    await p.locator('input[name=enTienda]').check();
    const conCosto = await p.inputValue('input[name=costo]');
    await Promise.all([p.waitForNavigation(), guardar()]);
    // Publicado y con el costo cargado: la API pública no lo muestra.
    const r = await p.request.get(`${BASE}/api/catalogo/productos/${slug}`);
    assert.equal(r.status(), 200);
    assert(conCosto && !/costo|650050/i.test(await r.text()), 'el costo se filtró en la API pública');
    await p.goto(BASE + href);
    await p.fill('input[name=costo]', costoAntes);
    await Promise.all([p.waitForNavigation(), guardar()]);
  }
  assert.equal(await web(), 200);
  assert.deepEqual(p.errores, []);
  console.log('OK', href, slug);
} finally {
  await nav.close();
}
