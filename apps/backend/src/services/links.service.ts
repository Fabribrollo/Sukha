import { asc, eq, max } from 'drizzle-orm';
import type { Db } from '../config';
import { link } from '../db/schema';
import { ErrorApp, noEncontrado } from '../utils/errores';
import { type EdicionLink, type NuevoLink, UrlLink, normalizarUrl } from '../validations/links.validation';
import { guardarConfiguracion, leerConfiguracion } from './configuracion.service';
import { archivoWebp } from '../utils/imagen';

// Página /links de la tienda: botones ordenables y una cabecera (logo, título y texto) que se editan en el panel.

export const listarLinks = (db: Db) => db.select().from(link).orderBy(asc(link.orden), asc(link.id));

export async function crearLink(db: Db, datos: ReturnType<typeof NuevoLink.parse>) {
  const [{ ultimo }] = await db.select({ ultimo: max(link.orden) }).from(link);
  const [fila] = await db.insert(link).values({ ...datos, activo: datos.activo ? 1 : 0, orden: (ultimo ?? 0) + 1 }).returning();
  return fila;
}

export async function editarLink(db: Db, id: number, datos: ReturnType<typeof EdicionLink.parse>) {
  const [actual] = await db.select().from(link).where(eq(link.id, id));
  if (!actual) throw noEncontrado('el link');
  const { activo, url, ...resto } = datos;
  let nuevaUrl: string | undefined;
  if (url !== undefined || datos.icono) {
    nuevaUrl = normalizarUrl(url ?? actual.url, datos.icono ?? actual.icono);
    const valida = UrlLink.safeParse(nuevaUrl);
    if (!valida.success) throw new ErrorApp(400, `url: ${valida.error.issues[0].message}`);
  }
  const [fila] = await db
    .update(link)
    .set({ ...resto, ...(nuevaUrl !== undefined && { url: nuevaUrl }), ...(activo !== undefined && { activo: activo ? 1 : 0 }) })
    .where(eq(link.id, id))
    .returning();
  return fila;
}

export async function eliminarLink(db: Db, id: number) {
  const borrados = await db.delete(link).where(eq(link.id, id)).returning({ id: link.id });
  if (!borrados.length) throw noEncontrado('el link');
  return { ok: true };
}

export async function ordenarLinks(db: Db, ids: number[]) {
  const existentes = await db.select({ id: link.id }).from(link);
  const conocidos = new Set(existentes.map((l) => l.id));
  if (new Set(ids).size !== ids.length || ids.some((id) => !conocidos.has(id))) throw noEncontrado('alguno de los links');
  await db.batch(ids.map((id, i) => db.update(link).set({ orden: i + 1 }).where(eq(link.id, id))) as [any, ...any[]]);
  return { ok: true };
}

// Lo que ve el panel: los links y la cabecera de la página.
export async function verLinks(db: Db, d1: D1Database) {
  const [links, config] = await Promise.all([listarLinks(db), leerConfiguracion(d1)]);
  return { links, cabecera: cabeceraDe(config) };
}

const cabeceraDe = (c: Awaited<ReturnType<typeof leerConfiguracion>>) => ({
  titulo: c.links_titulo,
  descripcion: c.links_descripcion,
  // Sin logo propio se usa el de la tienda (y, sin ninguno, el nombre en texto).
  logoPropio: c.links_logo_clave ? urlLogo(c.links_logo_clave) : null,
  logo: c.links_logo_clave ? urlLogo(c.links_logo_clave) : c.logo_clave ? urlLogo(c.logo_clave) : null,
});
const urlLogo = (clave: string) => `/api/imagenes/${clave}/grande.webp`;

// Lo que ve la tienda: solo los links activos.
export async function linksPublicos(db: Db, d1: D1Database) {
  const [links, config] = await Promise.all([db.select().from(link).where(eq(link.activo, 1)).orderBy(asc(link.orden), asc(link.id)), leerConfiguracion(d1)]);
  return {
    nombre: config.titulo_tienda,
    ...cabeceraDe(config),
    links: links.map((l) => ({ id: l.id, titulo: l.titulo, url: l.url, icono: l.icono })),
  };
}

// Logo propio de la página: un WebP en KV (links/{uuid}/grande.webp), igual que el de la tienda.
export async function subirLogoLinks(kv: KVNamespace, d1: D1Database, form: FormData) {
  const webp = (await archivoWebp(form, 'logo', true))!;
  const clave = `links/${crypto.randomUUID()}`;
  await kv.put(`${clave}/grande.webp`, webp.stream(), { metadata: { tipo: 'image/webp' } });
  const anterior = (await leerConfiguracion(d1)).links_logo_clave;
  await guardarConfiguracion(d1, 'links_logo_clave', clave);
  if (anterior) await kv.delete(`${anterior}/grande.webp`);
  return { clave };
}

export async function quitarLogoLinks(kv: KVNamespace, d1: D1Database) {
  const anterior = (await leerConfiguracion(d1)).links_logo_clave;
  await guardarConfiguracion(d1, 'links_logo_clave', '');
  if (anterior) await kv.delete(`${anterior}/grande.webp`);
  return { ok: true };
}
