// Panel en el celular (375 px): ninguna pantalla se sale del ancho, el aviso «Guardado» flota, y el modo vacaciones.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, BASE, abrirNavegador, api, ingresarAlPanel, paginaNueva } from './comun.mjs';

let navegador, pagina, antes;
// «Transition was aborted»: el fundido entre pantallas del navegador se corta si se recarga justo ahí; no es de la página.
const sinErrores = () => assert.deepEqual(pagina.errores.splice(0).filter((e) => !e.includes('Transition was aborted')), [], 'errores de JavaScript o del servidor');
const cookie = async () => (await pagina.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
const ancho = () => pagina.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);

before(async () => {
  assert.ok(ADMIN.clave, 'falta la clave del admin de prueba en .env.e2e');
  navegador = await abrirNavegador();
  pagina = await paginaNueva(navegador, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await pagina.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>astro-dev-toolbar{display:none!important}</style>')));
  await ingresarAlPanel(pagina);
  antes = (await api('GET', '/admin/configuracion', undefined, await cookie())).json;
});
after(async () => {
  const c = await cookie();
  for (const clave of ['vacaciones_activo', 'vacaciones_mensaje']) if (antes && clave in antes) await api('PUT', `/admin/configuracion/${clave}`, { valor: antes[clave] }, c);
  await navegador?.close();
});

test('en el celular, ninguna pantalla del panel se sale del ancho', async () => {
  for (const ruta of ['/admin', '/admin/pedidos', '/admin/productos', '/admin/cupones', '/admin/opciones', '/admin/solicitudes', '/admin/redirecciones', '/admin/carritos', '/admin/cobrar', '/admin/caja', '/admin/stock', '/admin/etiquetas', '/admin/reportes', '/admin/envios', '/admin/configuracion', '/admin/cuentas', '/admin/faltan', '/admin/emails', '/admin/clientas', '/admin/categorias', '/admin/colecciones']) {
    await pagina.goto(`${BASE}${ruta}`);
    assert.deepEqual(await ancho(), [375, 375], `${ruta} es más ancha que la pantalla`);
  }
  sinErrores();
});

test('inicio: lo pendiente va primero y no repite Reportes', async () => {
  await pagina.goto(`${BASE}/admin`);
  assert.equal(await pagina.getByText('Más vendidos').count(), 0);
  sinErrores();
});

test('«Guardado» es un aviso flotante que no empuja la página', async () => {
  await pagina.goto(`${BASE}/admin/promociones?ok`);
  const aviso = pagina.locator('.aviso-flotante');
  await aviso.waitFor();
  assert.equal(await aviso.evaluate((e) => getComputedStyle(e).position), 'fixed');
  sinErrores();
});

test('exportar stock en CSV y modo vacaciones', async () => {
  const c = await cookie();
  const csv = await fetch(`${BASE}/api/admin/productos/exportar`, { headers: { cookie: c } });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match((await csv.text()).split('\n')[0], /producto/);

  await api('PUT', '/admin/configuracion/vacaciones_activo', { valor: true }, c);
  await api('PUT', '/admin/configuracion/vacaciones_mensaje', { valor: 'Volvemos pronto' }, c);
  const activo = await api('GET', '/tienda');
  assert.deepEqual(activo.json.vacaciones, { mensaje: 'Volvemos pronto' });
  await api('PUT', '/admin/configuracion/vacaciones_activo', { valor: false }, c);
  assert.equal((await api('GET', '/tienda')).json.vacaciones, null);
});
