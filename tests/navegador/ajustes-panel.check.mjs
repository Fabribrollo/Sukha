// Ajustes, Vendedoras, Redirecciones, Emails, Ingresar y Faltan. Deja la configuración como estaba. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
p.setDefaultTimeout(12000);
p.setDefaultNavigationTimeout(12000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = async (n, pag = p) => { if (process.env.FOTOS) { await pag.waitForTimeout(400); await pag.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); } };
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `nada se sale de la pantalla (${p.url()})`);
const guardar = async () => { await p.getByRole('button', { name: 'Guardar' }).click(); await p.waitForURL(/[?&]ok/); };
const S = `e2e${Date.now().toString(36)}`;
const TOCADAS = ['ticket_mensaje', 'ticket_ancho_mm', 'etiqueta_tamano', 'caja_fondo_centavos', 'max_unidades_por_pedido', 'cuit', 'razon_social', 'horario_atencion'];
let antes;
let medio;
let redireccion;
let plantilla;
try {
  // ── Ingresar
  await escritorio();
  await p.goto(`${BASE}/admin/login`);
  await captura('Ingresar');
  await celular(); await sinDesborde(); await captura('cel-ingresar'); await escritorio();
  await ingresarAlPanel(p);
  antes = await api('GET', '/configuracion');

  // ── Ajustes: tarjetas, buscador y cada sección
  await p.goto(`${BASE}/admin/configuracion`);
  await captura('Ajustes');
  const buscar = p.getByLabel('¿Qué querés cambiar?');
  await p.waitForLoadState('networkidle');
  await buscar.fill('cuotas interes');
  assert.deepEqual(await p.locator('[data-ajuste]:visible b, [data-ajuste]:visible').evaluateAll((x) => x.map((e) => e.getAttribute('href'))), ['?ver=pagos']);
  await buscar.fill('zzzz');
  await p.getByText('No hay ningún ajuste').waitFor();
  await celular(); await p.goto(`${BASE}/admin/configuracion`); await sinDesborde(); await captura('cel-ajustes');
  for (const ver of ['negocio', 'logo', 'avisos', 'copia', 'medios', 'ticket', 'etiquetas', 'caja', 'pagos', 'reserva', 'anuncios', 'vacaciones']) {
    await celular(); await p.goto(`${BASE}/admin/configuracion?ver=${ver}`); await sinDesborde(); await captura(`cel-aj-${ver}`);
    await escritorio(); await captura(`aj-${ver}`);
  }

  // Un valor que no va no se guarda, y uno bueno sí
  await p.goto(`${BASE}/admin/configuracion?ver=reserva`);
  await p.waitForLoadState('networkidle');
  await p.locator('[name=max_unidades_por_pedido]').fill('muchas');
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByText('escribí un número').waitFor();
  await p.goto(`${BASE}/admin/configuracion`).catch(() => {});

  // ── Local: ticket, etiquetas, caja y medios
  const seccion = async (ver) => { await p.goto(`${BASE}/admin/configuracion?ver=${ver}`); await p.waitForLoadState('networkidle'); };
  await seccion('ticket');
  await p.locator('[name=ticket_mensaje]').fill(`Gracias ${S}`);
  await p.locator('[name=ticket_ancho_mm]').selectOption('58');
  await guardar();
  const [venta] = (await api('GET', '/local/ventas')).ventas;
  if (venta) {
    const t = await (await p.request.get(`${BASE}/admin/ventas-local/${venta.id}/ticket`)).text();
    assert(t.includes(`Gracias ${S}`) && t.includes('max-width:50mm'), 'el ticket usa el mensaje y el ancho');
  }
  await seccion('etiquetas');
  await p.locator('[name=etiqueta_tamano]').selectOption('50x30');
  await guardar();
  const variante = (await api('GET', '/stock')).variantes.find((v) => /^\d{6}$/.test(v.sku));
  if (variante) assert((await (await p.request.get(`${BASE}/admin/etiquetas/imprimir?i=${variante.id}:1`)).text()).includes('size: 50mm 30mm'));
  await seccion('caja');
  await p.locator('[name=caja_fondo_centavos]').fill('12.500');
  await guardar();
  const cfg = await api('GET', '/configuracion');
  assert.deepEqual([cfg.ticket_ancho_mm, cfg.etiqueta_tamano, cfg.caja_fondo_centavos], [58, '50x30', 1250000]);
  if (!(await api('GET', '/local/caja')).caja) {
    await p.goto(`${BASE}/admin/caja`);
    assert.match(await p.locator('[data-monto]').inputValue(), /12\.500/);
  }
  medio = (await api('GET', '/medios')).at(-1);
  await seccion('medios');
  await p.getByLabel(medio.nombre).click();
  await guardar();
  assert.notEqual((await api('GET', '/medios')).at(-1).activo, medio.activo);

  // ── Copia de seguridad: un archivo con los datos, sin contraseñas ni sesiones
  await seccion('copia');
  const [bajada] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Bajar la copia' }).click()]);
  const copia = JSON.parse(readFileSync(await bajada.path(), 'utf8'));
  assert(copia.datos.producto.length > 0 && !copia.datos.sesion && copia.datos.admin.every((a) => a.hash_contrasena === ''));

  // ── Vendedoras: alta, entra, se le corta el acceso y se borra
  await p.goto(`${BASE}/admin/cuentas`);
  await p.getByRole('button', { name: 'Agregar vendedora' }).click();
  const nueva = p.locator('#nueva');
  const clave = `clave-${S}`;
  await nueva.locator('[name=nombre]').fill(`Lu ${S}`);
  await nueva.locator('[name=email]').fill(`${S}@prueba.test`);
  await nueva.locator('[name=contrasena]').fill(clave);
  await nueva.getByRole('button', { name: 'Listo' }).click();
  await p.waitForURL(/\?ok/);
  const otra = await (await nav.newContext()).newPage();
  const entrar = async () => {
    await otra.goto(`${BASE}/admin/login`);
    await otra.locator('[name=email]').fill(`${S}@prueba.test`);
    await otra.locator('[name=contrasena]').fill(clave);
    await otra.getByRole('button', { name: 'Ingresar' }).click();
  };
  await entrar();
  await otra.waitForURL(/\/admin\/(cobrar|caja)/);
  assert.equal((await otra.request.get(`${BASE}/api/admin/cuentas`)).status(), 403);
  await p.goto(`${BASE}/admin/cuentas`);
  const fila = p.locator('details', { hasText: `Lu ${S}` });
  await fila.locator('summary').click();
  await fila.getByText('Entró hoy').waitFor();
  await captura('Cuentas');
  await celular(); await sinDesborde(); await captura('cel-cuentas'); await escritorio();
  await fila.getByLabel('Puede entrar').click();
  await fila.getByRole('button', { name: 'Listo' }).click();
  await p.waitForURL(/\?ok/);
  await fila.getByText('No puede entrar').waitFor();
  await otra.goto(`${BASE}/admin/cobrar`);
  await otra.waitForURL(/login/);
  await entrar();
  await otra.getByRole('alert').waitFor();
  await captura('ingresar-error', otra);
  await fila.locator('summary').click();
  await fila.getByRole('button', { name: 'Borrar' }).click();
  await fila.getByRole('button', { name: 'Sí, borrar' }).click();
  await p.waitForFunction((n) => !document.body.innerText.includes(n), `Lu ${S}`);

  // ── Redirecciones: se crea, la tienda la sigue y cuenta la visita
  await p.goto(`${BASE}/admin/redirecciones`);
  await p.getByRole('button', { name: 'Nueva' }).click();
  await p.locator('[name=desde]').fill(`/vieja-${S}`);
  await p.locator('[name=hacia]').fill('/contacto');
  await p.getByRole('button', { name: 'Agregar' }).click();
  await p.waitForURL(/\?ok/);
  redireccion = (await api('GET', '/redirecciones')).find((r) => r.desde === `/vieja-${S}`);
  const r = await p.request.get(`${BASE}/vieja-${S}`, { maxRedirects: 0 });
  assert.equal(r.headers().location, '/contacto');
  await p.reload();
  assert.equal((await api('GET', '/redirecciones')).find((x) => x.id === redireccion.id).visitas, 1);
  await captura('Redirecciones');
  await celular(); await sinDesborde(); await captura('cel-redirecciones'); await escritorio();
  await p.locator(`summary[aria-label$="/vieja-${S}"]`).click();
  await p.getByRole('button', { name: 'Sí, borrar' }).click();
  await p.waitForURL(/\?ok/);
  assert(!(await api('GET', '/redirecciones')).some((x) => x.id === redireccion.id));
  redireccion = null;

  // ── Emails: variable donde está el cursor, vista previa, guardar y restaurar
  await p.goto(`${BASE}/admin/emails`);
  await p.frameLocator('[data-vista-email]').locator('body').getByText('Ver mi pedido').first().waitFor();
  await captura('Emails');
  await p.goto(`${BASE}/admin/emails?t=pedido_cancelado`);
  await p.waitForLoadState('networkidle');
  plantilla = 'pedido_cancelado';
  await p.locator('[name=texto]').fill(`Prueba ${S} `);
  await p.getByRole('button', { name: 'Total' }).click();
  await p.frameLocator('[data-vista-email]').getByText(/Prueba .*45\.000/).waitFor();
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.waitForURL(/ok/);
  await p.getByRole('img', { name: 'Editado' }).waitFor();
  await celular(); await sinDesborde(); await captura('cel-emails');
  await p.goto(`${BASE}/admin/emails?t=carrito_whatsapp`); await sinDesborde(); await captura('cel-emails-wa'); await escritorio();
  await p.goto(`${BASE}/admin/emails?t=pedido_cancelado`);
  await p.getByRole('button', { name: 'Restaurar el original' }).click();
  await p.waitForURL(/ok/);
  assert.equal(await p.getByRole('button', { name: 'Restaurar el original' }).count(), 0);

  // ── Faltan: de a uno, con error, saltar y siguiente
  for (const c of ['cuit', 'razon_social', 'horario_atencion']) await api('PUT', `/configuracion/${c}`, { valor: '' });
  await celular();
  await p.goto(`${BASE}/admin/mas`); await sinDesborde(); await captura('Mas');
  await p.getByRole('link', { name: /Faltan \d+ datos/ }).click();
  await p.getByRole('heading', { name: '¿Cuál es tu CUIT?' }).waitFor();
  await captura('Faltan'); await sinDesborde();
  await p.getByLabel('CUIT').fill('123');
  await p.getByRole('button', { name: 'Siguiente' }).click();
  await p.getByRole('alert').waitFor();
  assert.equal(await p.getByLabel('CUIT').inputValue(), '123');
  const total = await p.getByRole('img', { name: /Dato 1 de/ }).getAttribute('aria-label');
  await p.getByLabel('CUIT').fill('20-12345678-9');
  await p.getByRole('button', { name: 'Siguiente' }).click();
  await p.getByRole('heading', { name: '¿A nombre de quién' }).waitFor();
  assert.equal(await p.getByRole('img', { name: /Dato 2 de/ }).getAttribute('aria-label'), total.replace('1', '2'));
  for (let i = 0; i < 20 && (await p.getByRole('button', { name: 'Saltar' }).count()); i++) { await p.getByRole('button', { name: 'Saltar' }).click(); await p.waitForURL(new RegExp(`saltados=${Array(i + 1).fill('[a-z_]+').join('%2C')}&`)); }
  await p.getByRole('heading', { name: 'Listo por ahora' }).waitFor();
  await captura('faltan-fin');
  await escritorio(); await p.goto(`${BASE}/admin/faltan`); await captura('faltan-pc');
  await p.goto(`${BASE}/admin/textos`); await p.getByRole('link', { name: 'Completar' }).waitFor(); await captura('Textos');
  console.log('Ajustes: bien');
} finally {
  if (antes) for (const c of TOCADAS) await pedir('PUT', `/configuracion/${c}`, { valor: antes[c] });
  for (const c of await api('GET', '/cuentas').catch(() => [])) if (/^e2e.*@prueba\.test$/.test(c.email)) await pedir('DELETE', `/cuentas/${c.id}`);
  if (medio) await pedir('PATCH', `/medios/${medio.id}`, { activo: medio.activo === 1 });
  if (redireccion) await pedir('DELETE', `/redirecciones/${redireccion.id}`);
  if (plantilla) await pedir('DELETE', `/plantillas/${plantilla}`);
  await nav.close();
}
