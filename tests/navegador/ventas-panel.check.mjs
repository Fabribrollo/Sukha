// Ventas online, Nueva venta, Cambios y Carritos: cargar una venta, cobrarla, enviarla, cambiarle el talle, pasarla a entregada y cancelar otra.
// Crea su producto y sus ventas; al final deja las ventas cerradas y archiva el producto. Solo contra la base local. FOTOS=carpeta guarda capturas.
import assert from 'node:assert/strict';
import { abrirNavegador, BASE, EMAIL_CLIENTA, ingresarAlPanel, LOCAL, paginaNueva } from './comun.mjs';

assert(LOCAL, 'Solo contra la base local.');
const nav = await abrirNavegador();
const p = await paginaNueva(nav, { permissions: ['clipboard-read', 'clipboard-write'] });
p.setDefaultTimeout(20000);
const escritorio = () => p.setViewportSize({ width: 1440, height: 900 });
const celular = () => p.setViewportSize({ width: 390, height: 844 });
const captura = (n) => process.env.FOTOS && p.screenshot({ path: `${process.env.FOTOS}/${n}.png` });
const pedir = (metodo, ruta, data) => p.request.fetch(`${BASE}/api${ruta}`, { method: metodo, data, headers: { origin: BASE } });
const api = async (...a) => { const r = await pedir(...a); assert(r.ok(), `${a[0]} ${a[1]}: ${r.status()} ${await r.text()}`); return r.json(); };
const S = `E2E ${Date.now().toString(36)}`;
const sinDesborde = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `nada se sale de la pantalla (${p.url()})`);
let producto;
const ventas = [];
try {
  await escritorio();
  await ingresarAlPanel(p);
  const { talles, colores } = await api('GET', '/admin/opciones');
  const categoria = (await api('GET', '/admin/categorias'))[0];
  producto = await api('POST', '/admin/productos', { nombre: `${S} remera`, categoriaId: categoria.id, precioCentavos: 3000000, pesoGramos: 300 });
  await api('PUT', `/admin/productos/${producto.id}/variantes`, { celdas: [0, 1].map((n) => ({ talleId: talles[n].id, colorId: colores[0].id, stock: 2, antes: 0 })), quitar: [] });
  // Sin foto no se puede publicar.
  await p.goto(`${BASE}/admin/productos/${producto.id}`);
  await p.locator('form[data-subida] input[type=file]').setInputFiles({ name: 'e2e.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await Promise.all([p.waitForNavigation(), p.getByRole('button', { name: 'Usar completa' }).click()]);
  await api('PATCH', `/admin/productos/${producto.id}`, { estado: 'publicado' });
  const stock = async () => (await api('GET', `/admin/productos/${producto.id}`)).variantes.map((v) => v.stock).join();
  assert.equal(await stock(), '2,2');

  // ── Nueva venta, con envío a domicilio y descuento
  await p.goto(`${BASE}/admin/pedidos/nuevo`);
  await p.locator('[data-buscar]').fill(S);
  await p.locator('[data-resultados] li').first().waitFor();
  assert.equal(await p.locator('[data-resultados] li').count(), 2);
  await p.keyboard.press('Enter');
  await p.locator('[data-elegidas] [data-mas]').click();
  await p.locator('[data-elegidas] [data-mas]').click(); // no hay más de 2
  assert.equal(await p.locator('[data-elegidas] [data-numero]').innerText(), '2');
  await p.locator('[name=nombre]').fill(`${S} Julia`);
  await p.locator('[name=telefono]').fill('299 555-0104');
  await p.locator('[name=email]').fill(EMAIL_CLIENTA);
  await p.getByText('Envío', { exact: true }).first().click();
  await p.locator('[name=codigoPostal]').fill('8300');
  await p.locator('[data-opciones] label').first().waitFor();
  await p.locator('[data-opciones] label').filter({ hasText: 'a domicilio' }).first().click();
  await p.locator('[name=direccion]').fill('9 de Julio 123, 2° B');
  await p.locator('[name=localidad]').fill('Neuquén');
  await p.locator('[name=provincia]').selectOption('Neuquén');
  await p.locator('[name=envio]').fill('5000');
  await p.locator('[name=descuento]').fill('1000');
  assert.match(await p.locator('[data-total]').innerText(), /64\.000/);
  await captura('VentaNueva');
  await celular(); await sinDesborde(); await captura('cel-nueva'); await escritorio();
  await p.locator('[data-crear]').click();
  await p.waitForURL(/venta=\d+/);
  const id = Number(new URL(p.url()).searchParams.get('venta'));
  ventas.push(id);
  let v = await api('GET', `/admin/pedidos/${id}`);
  assert.deepEqual([v.calle, v.altura, v.piso_depto, v.total_centavos, v.estado], ['9 de Julio', '123', '2° B', 6400000, 'pendiente_pago']);
  assert.equal(await stock(), '0,2');

  // ── Sin pagar → pagada (pregunta antes)
  const hoja = p.locator('.hoja');
  await hoja.getByText('Espera el pago').waitFor();
  assert.equal(await p.locator('a[data-venta]').first().getAttribute('aria-current') !== null || (await p.locator(`[data-venta="${id}"]`).count()) === 1, true);
  await captura('sin-pagar');
  await celular(); await sinDesborde(); await captura('Venta'); await escritorio();
  await hoja.getByRole('button', { name: 'Ya me pagó' }).click();
  await p.locator('dialog[open]').getByText(/¿Confirmar que entraron/).waitFor();
  await p.locator('dialog[open] button').last().click();
  await p.waitForURL(/ok/);
  assert.equal((await api('GET', `/admin/pedidos/${id}`)).estado, 'pagado');

  // ── Preparar: tildar lo juntado queda anotado; enviar pide el seguimiento
  await p.goto(`${BASE}/admin/pedidos/${id}`);
  assert.match(p.url(), /estado=pagado%2Cen_preparacion|estado=pagado,en_preparacion/);
  await hoja.getByText('Preparar y enviar').waitFor();
  await hoja.locator('[data-juntar] input').first().check();
  await captura('VentasWeb');
  await p.reload();
  assert(await hoja.locator('[data-juntar] input').first().isChecked(), 'recuerda lo juntado');
  await hoja.locator('[data-copiar^="E2E"]').click();
  assert.match(await p.evaluate(() => navigator.clipboard.readText().then((t) => t.replaceAll("\r", ""))), /9 de Julio 123, 2° B\nNeuquén, Neuquén \(CP 8300\)/);
  await celular(); await sinDesborde(); await captura('cel-preparar');
  await p.getByRole('link', { name: 'Volver a Ventas' }).click();
  await p.locator(`[data-venta="${id}"]`).waitFor();
  await sinDesborde(); await captura('Ventas'); await escritorio();
  await p.goto(`${BASE}/admin/pedidos/${id}`);
  await hoja.getByRole('button', { name: /cargar el seguimiento/ }).click();
  await p.locator('#pasar-enviado [name=numeroSeguimiento]').fill('AR123');
  await p.locator('#pasar-enviado form button').last().click();
  await p.waitForURL(/ok/);
  await hoja.getByText('En camino').waitFor();
  await hoja.getByText(/AR123/).first().waitFor();

  // ── Datos internos: guardar la nota no borra el seguimiento
  await hoja.getByText('Más datos').click();
  await hoja.locator('[name=notaInterna]').fill('Es para regalo');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await p.waitForURL(/ok/);
  v = await api('GET', `/admin/pedidos/${id}`);
  assert.deepEqual([v.nota_interna, v.numero_seguimiento], ['Es para regalo', 'AR123']);

  // ── Cambio de talle de una de las dos
  await api('POST', `/pedidos/${v.token_seguimiento}/solicitudes`, { tipo: 'cambio', motivo: 'Me quedó chico', items: [{ pedidoItemId: v.items[0].id, cantidad: 1 }] });
  await p.goto(`${BASE}/admin/solicitudes`);
  await p.locator('[data-solicitud]').filter({ hasText: S }).click();
  await hoja.getByText('Me quedó chico').waitFor();
  await hoja.getByRole('button', { name: 'Aprobar el cambio' }).click();
  assert.equal(await stock(), '0,2', 'sin elegir por cuál, no pasa nada');
  await hoja.locator('[data-quiere]').selectOption({ index: 1 });
  await hoja.getByText(/^Hay 2 en/).waitFor();
  await captura('CambiosWeb');
  await celular(); await sinDesborde(); await captura('cel-cambio'); await escritorio();
  await hoja.getByRole('button', { name: 'Aprobar el cambio' }).click();
  await p.waitForURL(/ok/);
  assert.equal(await stock(), '1,1');
  v = await api('GET', `/admin/pedidos/${id}`);
  assert.equal(v.items.length, 2);

  // ── Entregada, y se encuentra buscando
  await p.goto(`${BASE}/admin/pedidos/${id}`);
  await hoja.getByRole('button', { name: 'Ya la recibió' }).click();
  await p.waitForURL(/ok/);
  await p.goto(`${BASE}/admin/pedidos`);
  await p.locator('summary[aria-label="Buscar"]').click();
  await p.locator('[name=q]').fill(`${S} Julia`);
  await captura('buscar');
  await p.keyboard.press('Enter');
  await p.locator(`[data-venta="${id}"]`).getByText('Entregado').waitFor();

  // ── Otra con retiro: se cancela desde «…» y el stock vuelve
  await p.goto(`${BASE}/admin/pedidos/nuevo`);
  await p.locator('[data-buscar]').fill(S);
  await p.locator('[data-resultados] li').first().click();
  await p.locator('[name=nombre]').fill(`${S} Ana`);
  await p.locator('[name=telefono]').fill('299 555-0105');
  await p.getByText('Transferencia', { exact: true }).click();
  await p.locator('[data-crear]').click();
  await p.waitForURL(/venta=\d+/);
  ventas.push(Number(new URL(p.url()).searchParams.get('venta')));
  assert.equal(await stock(), '0,1');
  await hoja.locator('summary[aria-label="Más acciones"]').click();
  await captura('mas-acciones');
  await hoja.locator('[data-alta="pasar-cancelado"]').click();
  await p.locator('#pasar-cancelado form button').last().click();
  await p.waitForURL(/ok/);
  await hoja.getByText('Cancelada').first().waitFor();
  assert.equal(await stock(), '1,1');

  // ── Carritos
  await p.goto(`${BASE}/admin/carritos`);
  await p.getByText('Para recuperar').waitFor();
  await sinDesborde(); await captura('Carritos');
  await celular(); await sinDesborde(); await captura('cel-carritos');
  assert.deepEqual(p.errores.filter((e) => !/Transition was/.test(e)), []);
  console.log('OK');
} catch (e) {
  await captura('error');
  console.error(e.message.slice(0, 1500), '\n', e.stack?.split('\n').find((l) => l.includes('ventas-panel')));
  process.exitCode = 1;
} finally {
  if (producto) await pedir('PATCH', `/admin/productos/${producto.id}`, { estado: 'archivado' });
  await nav.close();
}
