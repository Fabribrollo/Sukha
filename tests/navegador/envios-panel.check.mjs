// Reportes y Envíos. Deja la zona de prueba pausada y el envío gratis como estaba. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
p.setDefaultTimeout(20000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = async (n) => { if (process.env.FOTOS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); } };
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `nada se sale de la pantalla (${p.url()})`);
const numero = (t) => Number(t.replace(/[^\d]/g, ''));
const S = `E2E ${Date.now().toString(36)}`;
let antes;
let zona;
try {
  await escritorio();
  await ingresarAlPanel(p);

  // ── Reportes: los números de la pantalla son los de la base, y los canales suman el total
  const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const rango = `desde=${hoy.slice(0, 5)}01-01&hasta=${hoy}`;
  const [junto, local, online] = await Promise.all(['', '&canal=local', '&canal=online'].map((c) => api('GET', `/reportes?${rango}${c}`)));
  assert.equal(junto.totales.ventas_centavos, local.totales.ventas_centavos + online.totales.ventas_centavos);
  assert.equal(junto.pagos.reduce((n, x) => n + x.ventas_centavos, 0), junto.totales.ventas_centavos);
  await p.goto(`${BASE}/admin/reportes?periodo=1a`);
  assert.equal(numero(await p.locator('[data-cifra=Ventas]').innerText()), junto.totales.ventas);
  await p.getByLabel('Dónde se vendió').selectOption('online');
  await p.waitForURL(/canal=online/);
  assert.equal(numero(await p.locator('[data-cifra=Ventas]').innerText()), online.totales.ventas);
  assert.match(p.url(), /periodo=1a/);
  await p.goto(`${BASE}/admin/reportes`);
  await captura('Reportes');
  for (const ver of ['productos', 'caja', 'ganancias']) { await p.goto(`${BASE}/admin/reportes?ver=${ver}&periodo=todo`); await sinDesborde(); await captura(`reportes-${ver}`); }
  assert((await pedir('GET', `/reportes/exportar?${rango}&tabla=productos`)).ok());
  await celular();
  for (const ver of ['', 'productos', 'ganancias', 'caja']) { await p.goto(`${BASE}/admin/reportes?ver=${ver}&periodo=1a`); await sinDesborde(); await captura(`cel-reportes-${ver}`); }
  await escritorio();

  // ── Envíos: zona nueva con su demora y sus códigos
  antes = await api('GET', '/zonas');
  await p.goto(`${BASE}/admin/envios`);
  await p.getByRole('button', { name: 'Nueva zona' }).click();
  const alta = p.locator('#alta-zona');
  await alta.locator('[name=nombre]').fill(S);
  await alta.locator('[name=precio]').fill('4500');
  await alta.locator('[name=demora]').fill('1 a 2 días');
  await alta.getByRole('button', { name: 'Crear zona' }).click();
  await p.waitForURL(/zona=\d+/);
  zona = Number(new URL(p.url()).searchParams.get('zona'));
  const ventana = p.locator(`#zona-${zona}`);
  // Un código que ninguna otra zona de Correo a domicilio tenga.
  const usados = antes.flatMap((z) => z.rangos);
  const cp = Array.from({ length: 8999 }, (_, i) => 9999 - i).find((n) => !usados.some((r) => r.cpDesde <= n && r.cpHasta >= n));
  if (cp) {
    await ventana.locator('[name=cpDesde]').fill(String(cp));
    await ventana.getByRole('button', { name: 'Agregar códigos postales' }).click();
    await p.waitForLoadState('load');
    await ventana.locator('[data-cerrar]').first().click();
    await p.getByLabel('Código postal', { exact: true }).fill(String(cp));
    await p.getByRole('button', { name: 'Ver', exact: true }).click();
    await p.waitForURL(/cp=/);
    await p.locator('#probar-cp').getByText('$ 4.500').waitFor();
  }
  await p.goto(`${BASE}/admin/envios`);
  await p.locator(`[data-zona="${zona}"]`).getByText('1 a 2 días').waitFor();

  // Envío gratis: el mismo monto en todas
  const gratis = p.locator('[data-gratis]');
  if (!(await gratis.getByRole('switch').isChecked())) await gratis.getByRole('switch').click();
  await gratis.locator('[name=desde]').fill('95000');
  assert.equal(await gratis.locator('[name=desde]').inputValue(), '$ 95.000');
  await gratis.getByRole('button', { name: 'Guardar' }).click();
  await p.waitForURL(/ok/);
  assert((await api('GET', '/zonas')).every((z) => z.gratisDesdeCentavos === 9500000));
  await captura('Envios');
  await Promise.all([p.waitForNavigation(), gratis.getByRole('switch').click()]);
  assert((await api('GET', '/zonas')).every((z) => z.gratisDesdeCentavos === null));
  for (const ver of ['retiro', 'bultos']) { await p.goto(`${BASE}/admin/envios?ver=${ver}`); await captura(`envios-${ver}`); }
  await p.goto(`${BASE}/admin/envios?ver=retiro`);
  await p.getByRole('button', { name: 'Editar', exact: true }).click();
  await captura('envios-retiro-editar');
  await p.goto(`${BASE}/admin/envios`);
  await p.getByRole('button', { name: 'Subir precios' }).click();
  await captura('envios-subir');
  await celular();
  for (const ver of ['', 'retiro', 'bultos']) { await p.goto(`${BASE}/admin/envios?ver=${ver}`); await sinDesborde(); await captura(`cel-envios-${ver}`); }
  assert.deepEqual(p.errores.filter((e) => !/Transition was/.test(e)), []);
  console.log('OK');
} catch (e) {
  await captura('error-envios');
  console.error(e.message.slice(0, 1500), '\n', e.stack?.split('\n').find((l) => l.includes('envios-panel')));
  process.exitCode = 1;
} finally {
  if (antes) for (const z of antes) await pedir('PATCH', `/zonas/${z.id}`, { gratisDesdeCentavos: z.gratisDesdeCentavos });
  if (zona) await pedir('PATCH', `/zonas/${zona}`, { activa: false });
  await nav.close();
}
