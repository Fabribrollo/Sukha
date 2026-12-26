// Inicio, Clientas y Descuentos. Lo que crea queda apagado al final. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav);
p.setDefaultTimeout(20000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api/admin${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const S = `E2E ${Date.now().toString(36)}`;
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `nada se sale de la pantalla (${p.url()})`);
let transferencia;
try {
  await escritorio();
  await ingresarAlPanel(p);
  transferencia = (await api('GET', '/configuracion')).descuento_transferencia_porcentaje;

  // ── Inicio
  const r = await api('GET', '/resumen');
  await p.goto(`${BASE}/admin`);
  await p.getByRole('heading', { name: 'Hoy' }).waitFor();
  assert.match(await p.locator('nav[aria-label="Pendientes"]').innerText(), new RegExp(`Esperan el pago\\s+${r.pendientes.esperan_pago}\\s`));
  await captura('Inicio');
  await celular();
  for (const periodo of ['1a', '1m', 'hoy', '7d']) { await p.goto(`${BASE}/admin?periodo=${periodo}`); await sinDesborde(); await captura(`cel-inicio-${periodo}`); }
  await escritorio();

  // ── Clientas
  await p.goto(`${BASE}/admin/clientas`);
  await captura('Clientas');
  await p.getByRole('button', { name: 'Nueva clienta' }).click();
  const telefono = `299 ${String(Date.now()).slice(-7)}`;
  await p.locator('#alta-clienta [name=nombre]').fill(`${S} Zoë`);
  await p.locator('#alta-clienta [name=telefono]').fill(telefono);
  await p.locator('#alta-clienta form button').last().click();
  await p.waitForURL(/clienta=\d+/);
  await p.locator('[data-detalle]').getByText('Todavía no compró').waitFor();
  assert.doesNotMatch(await p.locator('main').innerText(), /sin-email/);
  await p.goto(`${BASE}/admin/clientas?q=${encodeURIComponent(`${S} zoe`)}`);
  assert.equal(await p.locator('[data-clienta]').count(), 1);
  await p.goto(`${BASE}/admin/clientas?ver=compraron`);
  await p.locator('[data-detalle]').getByText('Lo que compró').waitFor();
  await celular(); await p.goto(`${BASE}/admin/clientas`); await sinDesborde(); await captura('cel-clientas');
  await p.locator('[data-clienta]').first().click();
  await p.getByRole('link', { name: 'Todas', exact: true }).waitFor();
  await p.waitForTimeout(600); await sinDesborde(); await captura('cel-clienta');
  await escritorio();

  // ── Descuentos
  await p.goto(`${BASE}/admin/promociones`);
  await p.getByRole('button', { name: 'Nueva promoción' }).click();
  await p.locator('#alta-promocion [name=nombre]').fill(S);
  await p.locator('#alta-promocion [name=tipo]').selectOption('2x1');
  await p.locator('#alta-promocion [name=alcance]').selectOption({ index: 0 });
  await captura('alta-promocion');
  await p.locator('#alta-promocion form button').last().click();
  await p.waitForURL(/ok/);
  const promo = p.locator('[data-promocion]').filter({ hasText: S });
  await promo.getByText('2×1').waitFor();
  assert(await promo.getByRole('switch').isChecked());
  await Promise.all([p.waitForNavigation(), promo.getByRole('switch').click()]);
  assert.equal(await promo.getByRole('switch').isChecked(), false);
  const codigo = `E2E${Date.now().toString(36).toUpperCase()}`;
  await p.getByRole('button', { name: 'Nuevo cupón' }).click();
  await p.locator('#alta-cupon [name=codigo]').fill(codigo);
  await p.locator('#alta-cupon [name=valor]').fill('10');
  await p.locator('#alta-cupon form button').last().click();
  await p.waitForURL(/ver=cupones/);
  const cupon = p.locator(`[data-cupon="${codigo}"]`);
  await cupon.getByText('10% de descuento').waitFor();
  await cupon.getByRole('button', { name: `Editar ${codigo}` }).click();
  await p.locator('#editar-cupon [name=activo]').click();
  await p.locator('#editar-cupon form button').last().click();
  await p.waitForURL(/ok/);
  await cupon.getByText('Pausado').waitFor();
  await p.goto(`${BASE}/admin/promociones`);
  await p.getByRole('button', { name: 'Editar Pagando por transferencia' }).click();
  await p.locator('#editar-transferencia [name=porcentaje]').fill('15');
  await p.locator('#editar-transferencia form button').last().click();
  await p.waitForURL(/ok/);
  await p.getByText('15%', { exact: true }).waitFor();
  await p.waitForTimeout(600);
  await captura('Descuentos');
  await celular(); await sinDesborde(); await captura('cel-descuentos');
  assert.deepEqual(p.errores.filter((e) => !/Transition was/.test(e)), []);
  console.log('OK');
} catch (e) {
  await captura('error');
  console.error(e.message.slice(0, 1500), '\n', e.stack?.split('\n').find((l) => l.includes('inicio-panel')));
  process.exitCode = 1;
} finally {
  if (transferencia !== undefined) await pedir('PUT', '/configuracion/descuento_transferencia_porcentaje', { valor: transferencia });
  await nav.close();
}
