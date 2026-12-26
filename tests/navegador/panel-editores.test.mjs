// Editores de la tienda: pestañas Portada | Cabecera, orden solo con el asa (sin flechas), y fotos de producto
// (tocar la foto reencuadra; tocar el color la reasigna).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, abrirNavegador, ingresarAlPanel, paginaNueva } from './comun.mjs';

let navegador, pagina;
before(async () => {
  navegador = await abrirNavegador();
  pagina = await paginaNueva(navegador, { viewport: { width: 1440, height: 900 } });
  await ingresarAlPanel(pagina);
});
after(async () => {
  await pagina?.request.delete(`${BASE}/api/admin/cabecera/borrador`).catch(() => {});
  await navegador?.close();
});

test('pestañas Portada | Cabecera en escritorio y celular', async () => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await pagina.setViewportSize(vp);
    await pagina.goto(`${BASE}/admin/portada`);
    const nav = pagina.getByRole('navigation', { name: 'Diseño de la tienda' });
    assert.equal(await nav.getByRole('link', { name: 'Portada' }).getAttribute('aria-current'), 'page');
    await nav.getByRole('link', { name: 'Menú' }).click();
    await pagina.waitForURL(/\/admin\/cabecera/);
    assert.equal(await pagina.getByRole('navigation', { name: 'Diseño de la tienda' }).getByRole('link', { name: 'Menú' }).getAttribute('aria-current'), 'page');
    await pagina.locator('[data-secciones] > li').first().waitFor();
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });
  // Menú lateral: una sola entrada «Diseño de la tienda», activa en las dos rutas.
  const lateral = pagina.locator('nav[aria-label=Principal]');
  assert.equal(await lateral.getByRole('link', { name: 'Cabecera', exact: true }).count(), 0);
  assert.equal(await lateral.getByRole('link', { name: 'Diseño de la tienda' }).getAttribute('aria-current'), 'page');
  assert.equal(await pagina.locator('h1').first().innerText(), 'Menú');
  assert.deepEqual(pagina.errores, []);
});

test('portada y cabecera: sin flechas de subir/bajar, solo asa', async () => {
  await pagina.goto(`${BASE}/admin/portada`);
  await pagina.locator('[data-secciones] > li').first().waitFor();
  assert.equal(await pagina.locator('[data-subir], [data-bajar], [data-subir-chip]').count(), 0);
  assert.ok((await pagina.locator('[data-secciones] [data-asa]').count()) > 1);
  await pagina.goto(`${BASE}/admin/cabecera`);
  await pagina.locator('[data-secciones] > li').first().waitFor();
  assert.equal(await pagina.locator('[data-subir], [data-bajar]').count(), 0);
});
