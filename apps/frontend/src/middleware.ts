import { defineMiddleware } from 'astro:middleware';
import { waitUntil } from 'cloudflare:workers';
import { api } from './lib/api';
import { invalidarTienda } from './lib/tienda';

// Quién está en el panel. Se recuerda 30 segundos por sesión para no esperar a la base en cada pantalla (cada pedido de
// datos del panel igual vuelve a controlar la sesión en el backend, así que esto solo acelera el marco de la página).
const sesiones = new Map<string, { vence: number; admin: App.Locals['admin'] }>();
async function quienEs(request: Request) {
  const cookie = request.headers.get('cookie') ?? '';
  const guardada = sesiones.get(cookie);
  if (guardada && guardada.vence > Date.now()) return guardada.admin;
  const r = await api(request, '/api/admin/yo');
  if (!r.ok) return (sesiones.delete(cookie), null);
  const admin = (await r.json()) as App.Locals['admin'];
  if (sesiones.size > 100) sesiones.clear();
  sesiones.set(cookie, { vence: Date.now() + 30_000, admin });
  return admin;
}

// Páginas públicas que se guardan 30 s en la caché del borde, ya armadas: una visita que las encuentra no vuelve a renderizar
// (el plan gratis corta a los 10 ms de CPU y el layout está cerca). Solo anónimas: sin sesión de admin ni vista previa.
// Quedan afuera el carrito, el checkout, el seguimiento y todo lo que depende de quien mira.
// En workers.dev (staging) la Cache API no guarda nada: ahí se renderiza siempre.
const SIN_CACHE = /^\/(admin|api|carrito|checkout|pedido|recuperar|buscar|arrepentimiento)(\/|$)/;
const TTL_PAGINA = 30;

export const onRequest = defineMiddleware(async (context, next) => {
  // En el dominio propio hay una sola dirección: https y sin www (buscadores y cookie de sesión).
  const { protocol, hostname, pathname: ruta, search } = context.url;
  const propio = hostname === 'sukhaind.com.ar' || hostname === 'www.sukhaind.com.ar';
  if (propio && (protocol === 'http:' || hostname.startsWith('www.'))) return context.redirect(`https://sukhaind.com.ar${ruta}${search}`, 301);
  // Las respuestas de /api ya traen sus cabeceras de seguridad desde el backend.
  if (ruta.startsWith('/api/')) return next();

  // Todas las páginas del panel, salvo el login, exigen sesión: se le pregunta al backend quién es.
  const esPanel = ruta === '/admin' || ruta.startsWith('/admin/');
  if (esPanel && ruta !== '/admin/login') {
    const admin = await quienEs(context.request);
    if (!admin) return context.redirect('/admin/login');
    context.locals.admin = admin;
    // La vendedora solo usa el punto de venta (el backend le cierra lo demás).
    if (admin.rol !== 'administrador' && !/^\/admin\/(cobrar|ventas-local|caja)(\/|$)/.test(ruta)) return context.redirect('/admin/cobrar');
  }

  const cache = typeof caches === 'undefined' ? null : caches.default;
  const cacheable =
    !!cache && context.request.method === 'GET' && !esPanel && !SIN_CACHE.test(ruta) && !context.url.searchParams.has('vista-previa') && !context.request.headers.get('cookie')?.includes('sesion');
  const clave = new Request(new URL(`/_pagina${ruta}${search}`, context.url));
  if (cacheable) {
    const guardada = await cache!.match(clave).catch(() => undefined);
    if (guardada) {
      const r = new Response(guardada.body, guardada);
      r.headers.delete('cache-control');
      return r;
    }
  }
  const respuesta = await next();
  // Los formularios del panel guardan por el servidor, sin pasar por el proxy de /api: lo guardado se ve en la próxima carga de la tienda.
  if (esPanel && context.request.method === 'POST') await invalidarTienda(context.request).catch(() => {});
  // La sesión se pudo haber cortado mientras se la recordaba (venció o le sacaron el acceso): va al login, no a la página de error.
  if (esPanel && respuesta.status >= 500 && sesiones.delete(context.request.headers.get('cookie') ?? '') && !(await quienEs(context.request))) return context.redirect('/admin/login');
  // Una dirección de la tienda que no existe: si hay una redirección cargada (o creada al cambiar un slug), se manda ahí.
  if (respuesta.status === 404 && !esPanel && context.request.method === 'GET') {
    const r = await api(context.request, `/api/redireccion?${new URLSearchParams({ ruta })}`);
    if (r.ok) {
      const { hacia, tipo } = (await r.json()) as { hacia: string; tipo: 301 | 302 };
      return new Response(null, { status: tipo, headers: { location: `${hacia}${context.url.search}` } });
    }
  }
  const h = respuesta.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  // Nadie puede meter la tienda en un iframe (clickjacking); la única excepción son las vistas previas del panel.
  const vistaPreviaDelPanel = (ruta === '/' || ruta === '/links') && context.url.searchParams.has('vista-previa');
  h.set('X-Frame-Options', vistaPreviaDelPanel ? 'SAMEORIGIN' : 'DENY');
  // La política de contenido de la tienda la arma Astro (astro.config.mjs, security.csp) con la huella de cada script.
  if (vistaPreviaDelPanel) {
    const csp = h.get('Content-Security-Policy');
    h.set('Content-Security-Policy', csp ? csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'") : "frame-ancestors 'self'");
  }
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin'); // el link de seguimiento no viaja a otros sitios
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (esPanel) {
    h.set('Cache-Control', 'no-store');
    // El panel solo carga recursos propios y reemplaza la política de la tienda por esta, más estricta. En desarrollo Astro
    // inyecta scripts suyos, así que rige solo publicado.
    if (import.meta.env.PROD) {
      h.set(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'inline-speculation-rules'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; form-action 'self'; base-uri 'self'",
      );
    }
  }
  // La página de error amable (pages/500.astro, la única con Retry-After) sale como 503, corte momentáneo: Astro le pone 500.
  if (cacheable && respuesta.status === 200 && !h.has('set-cookie') && h.get('content-type')?.startsWith('text/html')) {
    const copia = new Response(respuesta.clone().body, respuesta);
    copia.headers.set('cache-control', `public, max-age=${TTL_PAGINA}`);
    waitUntil(cache!.put(clave, copia).catch(() => {}));
  }
  if (respuesta.status === 500 && h.has('retry-after')) return new Response(respuesta.body, { status: 503, headers: h });
  return respuesta;
});
