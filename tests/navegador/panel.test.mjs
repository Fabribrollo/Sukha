// El panel de admin en un navegador real: login, cada pantalla sin errores, portada con arrastre de secciones y cierre de
// sesión. Lo propio de cada pantalla lo prueban los *-panel.check.mjs (solo en local).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, BASE, LOCAL, PREFIJO, abrirNavegador, api, ingresarAlPanel, paginaNueva } from './comun.mjs';

let navegador, pagina;
const sufijo = Date.now().toString(36);
const sinErrores = () => assert.deepEqual(pagina.errores.splice(0), [], 'errores de JavaScript o del servidor');
const cookie = async () => (await pagina.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');

before(async () => {
  assert.ok(ADMIN.clave, 'falta la clave del admin de prueba en .env.e2e');
  navegador = await abrirNavegador();
  pagina = await paginaNueva(navegador);
});
after(() => navegador?.close());

test('login: sin sesión manda al login, una contraseña mala avisa y la buena entra', async () => {
  await pagina.goto(`${BASE}/admin/productos`);
  assert.equal(new URL(pagina.url()).pathname, '/admin/login');
  await pagina.fill('input[name=email]', ADMIN.email);
  await pagina.fill('input[name=contrasena]', 'contraseña-incorrecta-e2e');
  await pagina.click('button:has-text("Ingresar")');
  await pagina.getByRole('alert').waitFor();
  await ingresarAlPanel(pagina);
  await pagina.getByRole('heading', { level: 1 }).waitFor();
  sinErrores();
});

const PANTALLAS = {
  '/admin': null,
  '/admin/pedidos': 'Ventas online',
  '/admin/productos': 'Productos',
  '/admin/productos/carga-rapida': null,
  '/admin/categorias': 'Categorías',
  '/admin/colecciones': null,
  '/admin/portada': 'Portada',
  '/admin/cobrar': null,
  '/admin/ventas-local': 'Ventas del local',
  '/admin/caja': null,
  '/admin/caja/cierres': null,
  '/admin/stock': null,
  '/admin/stock/movimientos': null,
  '/admin/stock/ingreso': null,
  '/admin/etiquetas': null,
  '/admin/cabecera': null,
  '/admin/textos': null,
  '/admin/links': null,
  '/admin/promociones': 'Descuentos',
  '/admin/cuentas': 'Vendedoras',
  '/admin/faltan': null,
  '/admin/mas': 'Más',
  '/admin/envios': null,
  '/admin/configuracion': null,
  '/admin/reportes': null,
  '/admin/carritos': null,
  '/admin/emails': null,
  '/admin/redirecciones': 'Redirecciones',
  '/admin/cupones': null,
  '/admin/clientas': null,
  '/admin/solicitudes': null,
  '/admin/opciones': null,
  '/admin/banners': null,
};

test('cada pantalla del panel carga con su título y sin errores', async () => {
  const fallas = [];
  for (const [ruta, titulo] of Object.entries(PANTALLAS)) {
    const r = await pagina.goto(`${BASE}${ruta}`);
    const h1 = (await pagina.locator('h1').first().textContent({ timeout: 5000 }).catch(() => ''))?.trim();
    const errores = pagina.errores.splice(0);
    if (r.status() !== 200 || !h1 || (titulo && h1 !== titulo) || errores.length) fallas.push(`${ruta}: ${r.status()} «${h1}» ${errores.join(' | ')}`);
  }
  // El detalle de la última venta y del primer producto, si hay.
  const c = await cookie();
  const venta = (await api('GET', '/admin/pedidos', undefined, c)).json?.[0];
  const producto = (await api('GET', '/admin/productos', undefined, c)).json?.[0];
  for (const ruta of [venta && `/admin/pedidos/${venta.id}`, producto && `/admin/productos/${producto.id}`].filter(Boolean)) {
    const r = await pagina.goto(`${BASE}${ruta}`);
    const errores = pagina.errores.splice(0);
    if (r.status() !== 200 || errores.length) fallas.push(`${ruta}: ${r.status()} ${errores.join(' | ')}`);
  }
  assert.deepEqual(fallas, []);
});

test('emails: cada plantilla abre su editor', async () => {
  await pagina.goto(`${BASE}/admin/emails`);
  await pagina.locator('textarea[name=texto]').waitFor();
  sinErrores();
});

// La portada se edita en un borrador compartido: en staging solo se mira, para no pisar un borrador de Fabrizio.
test('local: portada, arrastrar una sección cambia el orden del borrador', { skip: !LOCAL || undefined }, async () => {
  const c = await cookie();
  const antes = (await api('GET', '/admin/portada', undefined, c)).json;
  try {
    await pagina.goto(`${BASE}/admin/portada`);
    const filas = pagina.locator('[data-secciones] > li');
    await filas.nth(1).waitFor();
    const orden = async () => filas.evaluateAll((l) => l.map((f) => f.dataset.id));
    const inicial = await orden();
    // Arrastra la primera sección debajo de la segunda, con el mouse, como una persona.
    const asa = await filas.nth(0).locator('[data-asa]').boundingBox();
    const destino = await filas.nth(1).boundingBox();
    await pagina.mouse.move(asa.x + asa.width / 2, asa.y + asa.height / 2);
    await pagina.mouse.down();
    await pagina.mouse.move(asa.x + asa.width / 2, destino.y + destino.height * 0.8, { steps: 15 });
    await pagina.mouse.up();
    await pagina.getByText('Guardado en el borrador').waitFor();
    const nuevo = await orden();
    assert.deepEqual(nuevo.slice(0, 2), [inicial[1], inicial[0]], 'la lista cambió de orden');
    const borrador = (await api('GET', '/admin/portada', undefined, c)).json.borrador;
    assert.deepEqual(borrador.secciones.slice(0, 2).map((s) => s.id), [inicial[1], inicial[0]], 'y el borrador se guardó así');
    // Deshacer vuelve al orden anterior.
    await pagina.getByRole('button', { name: 'Deshacer' }).click();
    await pagina.waitForFunction((ids) => [...document.querySelectorAll('[data-secciones] > li')].map((f) => f.dataset.id).join() === ids, inicial.join());
    sinErrores();
  } finally {
    // Deja el borrador como estaba.
    if (antes.borrador) await api('PUT', '/admin/portada/borrador', antes.borrador, c);
    else await api('DELETE', '/admin/portada/borrador', undefined, c);
  }
});

test('local: portada, ordenar con el teclado desde el botón de arrastre', { skip: !LOCAL || undefined }, async () => {
  const c = await cookie();
  const antes = (await api('GET', '/admin/portada', undefined, c)).json;
  try {
    await pagina.goto(`${BASE}/admin/portada`);
    const filas = pagina.locator('[data-secciones] > li');
    await filas.nth(1).waitFor();
    const inicial = await filas.evaluateAll((l) => l.map((f) => f.dataset.id));
    await filas.nth(0).locator('[data-asa]').focus();
    await pagina.keyboard.press('ArrowDown');
    await pagina.waitForTimeout(1200);
    const nuevo = await filas.evaluateAll((l) => l.map((f) => f.dataset.id));
    assert.deepEqual(nuevo.slice(0, 2), [inicial[1], inicial[0]], 'la flecha abajo sobre el asa debería bajar la sección');
  } finally {
    if (antes.borrador) await api('PUT', '/admin/portada/borrador', antes.borrador, c);
    else await api('DELETE', '/admin/portada/borrador', undefined, c);
  }
});

test('cerrar sesión: vuelve al login y el panel ya no abre', async () => {
  await pagina.goto(`${BASE}/admin`);
  await pagina.getByRole('button', { name: 'Cerrar sesión' }).click();
  await pagina.waitForURL(`${BASE}/admin/login`);
  await pagina.goto(`${BASE}/admin/productos`);
  assert.equal(new URL(pagina.url()).pathname, '/admin/login');
});
