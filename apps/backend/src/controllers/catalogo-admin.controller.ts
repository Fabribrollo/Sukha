import type { Context } from 'hono';
import { type AppEnv, conectar } from '../config';
import * as catalogo from '../services/catalogo-admin.service';
import * as cabecera from '../services/cabecera.service';
import { Cabecera } from '../validations/cabecera.validation';
import { aCsv, conteosProductos as conteos, stockParaExportar } from '../services/reportes.service';
import { editarImagen, eliminarImagen, leerOriginal, ordenarImagenes, reemplazarImagen, subirImagen } from '../services/imagenes.service';
import * as links from '../services/links.service';
import { EdicionLink, NuevoLink, OrdenLinks } from '../validations/links.validation';
import { quitarFavicon, quitarLogo, subirFavicon, subirLogo } from '../services/logo.service';
import * as portada from '../services/portada.service';
import { descartarBorrador, guardarBorrador, leerPortadas, publicarBorrador, subirImagenPortada } from '../services/portada-secciones.service';
import { Portada } from '../validations/portada.validation';
import { quitarImagenDeCategoria, subirImagenDeCategoria } from '../services/categoria-imagen.service';
import * as tarifas from '../services/tarifas.service';
import { crearRedireccion, eliminarRedireccion, listarRedirecciones } from '../services/redirecciones.service';
import * as vt from '../validations/tienda.validation';
import { ErrorApp } from '../utils/errores';
import { cuerpo, idDe } from '../utils/http';
import * as v from '../validations/catalogo.validation';

type C = Context<AppEnv>;

export const listarCategorias = async (c: C) => c.json(await catalogo.listarCategorias(conectar(c.env)));
export const crearCategoria = async (c: C) =>
  c.json(await catalogo.crearCategoria(conectar(c.env), await cuerpo(c, v.NuevaCategoria)), 201);
export const ordenarCategorias = async (c: C) =>
  c.json(await catalogo.ordenarCategorias(conectar(c.env), (await cuerpo(c, v.OrdenCategorias)).ids));
export const editarCategoria = async (c: C) =>
  c.json(await catalogo.editarCategoria(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionCategoria)));

export async function eliminarCategoria(c: C) {
  const db = conectar(c.env);
  const id = idDe(c);
  await catalogo.verificarBorrarCategoria(db, id);
  await quitarImagenDeCategoria(c.env.IMAGENES, db, id).catch(() => {}); // sin foto no hay nada que quitar
  return c.json(await catalogo.eliminarCategoria(db, id));
}
export const eliminarColeccion = async (c: C) => c.json(await catalogo.eliminarColeccion(conectar(c.env), idDe(c)));

export const verCabecera = async (c: C) => c.json(await cabecera.verCabecera(conectar(c.env), c.env.DB));
export const guardarCabecera = async (c: C) => c.json(await cabecera.guardarCabecera(c.env.DB, await cuerpo(c, Cabecera)));
export const restaurarCabecera = async (c: C) => c.json(await cabecera.restaurarCabecera(c.env.DB));
export const guardarBorradorCabecera = async (c: C) => c.json(await cabecera.guardarBorradorCabecera(c.env.DB, await cuerpo(c, Cabecera)));
export const descartarBorradorCabecera = async (c: C) => c.json(await cabecera.descartarBorradorCabecera(c.env.DB));
export async function publicarCabecera(c: C) {
  if (!(await cabecera.publicarBorradorCabecera(c.env.DB))) throw new ErrorApp(409, 'No hay borrador para publicar.');
  return c.json({ ok: true });
}

export const listarColecciones = async (c: C) => c.json(await catalogo.listarColecciones(conectar(c.env)));
export const crearColeccion = async (c: C) =>
  c.json(await catalogo.crearColeccion(conectar(c.env), await cuerpo(c, v.NuevaColeccion)), 201);
export const editarColeccion = async (c: C) =>
  c.json(await catalogo.editarColeccion(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionColeccion)));

export const listarProductos = async (c: C) =>
  c.json(await catalogo.listarProductos(conectar(c.env), { estado: c.req.query('estado'), q: c.req.query('q'), marcaId: Number(c.req.query('marca')) || undefined, categoriaId: Number(c.req.query('categoria')) || undefined, stock: c.req.query('stock') }));
export const conteosProductos = async (c: C) => c.json(await conteos(c.env.DB));
export const exportarStock = async (c: C) =>
  c.body(aCsv(await stockParaExportar(c.env.DB)), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="stock.csv"' });
export const obtenerProducto = async (c: C) => c.json(await catalogo.obtenerProducto(conectar(c.env), idDe(c)));
export const crearProducto = async (c: C) =>
  c.json(await catalogo.crearProducto(conectar(c.env), await cuerpo(c, v.NuevoProducto)), 201);
export const crearProductosEnLote = async (c: C) =>
  c.json(await catalogo.crearProductosEnLote(c.env.DB, c.get('adminId'), await cuerpo(c, v.NuevoLote)), 201);
export const editarProducto = async (c: C) =>
  c.json(await catalogo.editarProducto(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionProducto)));
export async function venderEnTienda(c: C) {
  const { ids, enTienda } = await cuerpo(c, v.VenderEnTienda);
  return c.json({ cambiados: await catalogo.venderEnTienda(c.env.DB, ids, enTienda) });
}
export const sugerencias = async (c: C) => c.json(await catalogo.sugerencias(c.env.DB));
export const eliminarProducto = async (c: C) => c.json({ resultado: await catalogo.eliminarProducto(c.env.DB, c.env.IMAGENES, idDe(c)) });
export const duplicarProducto = async (c: C) => c.json(await catalogo.duplicarProducto(conectar(c.env), idDe(c)), 201);

export const guardarVariantes = async (c: C) =>
  c.json(await catalogo.guardarVariantes(c.env.DB, c.var.adminId, idDe(c), await cuerpo(c, v.TablaVariantes)));
export const crearVariante = async (c: C) =>
  c.json(
    await catalogo.crearVariante(c.env.DB, conectar(c.env), c.var.adminId, idDe(c), await cuerpo(c, v.NuevaVariante)),
    201,
  );
export const editarVariante = async (c: C) =>
  c.json(await catalogo.editarVariante(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionVariante)));
export const borrarVariante = async (c: C) => c.json({ resultado: await catalogo.borrarVariante(c.env.DB, idDe(c)) });
export const moverStock = async (c: C) =>
  c.json(await catalogo.moverStock(c.env.DB, c.var.adminId, idDe(c), await cuerpo(c, v.MovimientoStock)));
export const movimientosDeVariante = async (c: C) => c.json(await catalogo.movimientosDeVariante(c.env.DB, idDe(c)));

// La foto llega como formulario con tres archivos (chico, mediano, grande) y, opcionales, colorId y textoAlternativo.
export async function subirFoto(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con los archivos de la foto.');
  const colorId = Number(form.get('colorId')) || null;
  const textoAlternativo = String(form.get('textoAlternativo') ?? '').trim().slice(0, 200) || null;
  return c.json(await subirImagen(c.env.IMAGENES, conectar(c.env), idDe(c), form, { colorId, textoAlternativo }), 201);
}
// La original sin recortar, solo para el panel (nunca en caché ni en la tienda).
export async function originalDeFoto(c: C) {
  const original = await leerOriginal(c.env.IMAGENES, conectar(c.env), idDe(c));
  if (!original) throw new ErrorApp(404, 'Esta foto no tiene original guardado.');
  return new Response(original, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' } });
}
export async function reencuadrarFoto(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con los archivos de la foto.');
  return c.json(await reemplazarImagen(c.env.IMAGENES, conectar(c.env), idDe(c), form));
}
export async function subirLogoTienda(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con el archivo del logo.');
  return c.json(await subirLogo(c.env.IMAGENES, c.env.DB, form), 201);
}
export const quitarLogoTienda = async (c: C) => c.json(await quitarLogo(c.env.IMAGENES, c.env.DB));
export async function subirFaviconTienda(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con el archivo del favicon.');
  return c.json(await subirFavicon(c.env.IMAGENES, c.env.DB, form), 201);
}
export const quitarFaviconTienda = async (c: C) => c.json(await quitarFavicon(c.env.IMAGENES, c.env.DB));
export const vistaPreviaPrecios = async (c: C) => {
  const conexion = conectar(c.env);
  return c.json(await tarifas.vistaPrevia(c.env, conexion, await cuerpo(c, vt.ActualizarPrecios)));
};
export const aplicarPrecios = async (c: C) => c.json(await tarifas.aplicarPrecios(c.env, conectar(c.env), await cuerpo(c, vt.ActualizarPrecios)));
export const verPortadas = async (c: C) => c.json(await leerPortadas(c.env.DB));
export const guardarBorradorPortada = async (c: C) => (await guardarBorrador(c.env.DB, await cuerpo(c, Portada)), c.json({ ok: true }));
export async function subirImagenDePortada(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con la foto.');
  return c.json(await subirImagenPortada(c.env.IMAGENES, form), 201);
}
export const descartarBorradorPortada = async (c: C) => (await descartarBorrador(c.env.DB), c.json({ ok: true }));
export async function publicarPortada(c: C) {
  const publicada = await publicarBorrador(c.env.DB);
  if (!publicada) throw new ErrorApp(409, 'No hay borrador para publicar.');
  return c.json({ ok: true });
}
export async function subirImagenCategoria(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con la imagen.');
  return c.json(await subirImagenDeCategoria(c.env.IMAGENES, conectar(c.env), idDe(c), form), 201);
}
export const quitarImagenCategoria = async (c: C) => c.json(await quitarImagenDeCategoria(c.env.IMAGENES, conectar(c.env), idDe(c)));
export const ordenarFotos = async (c: C) =>
  c.json(await ordenarImagenes(conectar(c.env), idDe(c), (await cuerpo(c, v.OrdenImagenes)).ids));
export const agregarAColeccion = async (c: C) =>
  c.json(await catalogo.agregarProductosAColeccion(conectar(c.env), idDe(c), (await cuerpo(c, v.ProductosDeColeccion)).productoIds));
export const elegirDeColeccion = async (c: C) => c.json(await catalogo.elegirProductosDeColeccion(c.env.DB, idDe(c), (await cuerpo(c, v.PrendasDeColeccion)).productoIds));
export const quitarDeColeccion = async (c: C) =>
  c.json(await catalogo.quitarProductoDeColeccion(conectar(c.env), idDe(c), idDe(c, 'productoId')));
export const editarFoto = async (c: C) =>
  c.json(await editarImagen(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionImagen)));
export async function eliminarFoto(c: C) {
  await eliminarImagen(c.env.IMAGENES, conectar(c.env), idDe(c));
  return c.json({ ok: true });
}

// ───────────── Banners de la portada ─────────────
export const listarBanners = async (c: C) => c.json(await portada.listarBanners(conectar(c.env)));

// Formulario con el archivo "escritorio" (y opcional "movil") más enlace, textoAlternativo, desde y hasta.
export async function crearBanner(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con la imagen del banner.');
  const campo = (nombre: string) => String(form.get(nombre) ?? '').trim() || null;
  const datos = v.DatosBanner.safeParse({
    textoAlternativo: campo('textoAlternativo'),
    enlace: campo('enlace'),
    desde: campo('desde'),
    hasta: campo('hasta'),
  });
  if (!datos.success) throw new ErrorApp(400, `${datos.error.issues[0].path.join('.')}: ${datos.error.issues[0].message}`);
  return c.json(await portada.crearBanner(c.env.IMAGENES, conectar(c.env), form, datos.data), 201);
}
export const editarBanner = async (c: C) =>
  c.json(await portada.editarBanner(conectar(c.env), idDe(c), await cuerpo(c, v.EdicionBanner)));
export async function eliminarBanner(c: C) {
  await portada.eliminarBanner(c.env.IMAGENES, conectar(c.env), idDe(c));
  return c.json({ ok: true });
}

export const verRedirecciones = async (c: C) => c.json(await listarRedirecciones(conectar(c.env)));
export const agregarRedireccion = async (c: C) => c.json(await crearRedireccion(conectar(c.env), await cuerpo(c, v.NuevaRedireccion)), 201);
export const quitarRedireccion = async (c: C) => c.json(await eliminarRedireccion(conectar(c.env), idDe(c)));

// ───────────── Página /links ─────────────
export const verLinks = async (c: C) => c.json(await links.verLinks(conectar(c.env), c.env.DB));
export const crearLink = async (c: C) => c.json(await links.crearLink(conectar(c.env), await cuerpo(c, NuevoLink)), 201);
export const editarLink = async (c: C) => c.json(await links.editarLink(conectar(c.env), idDe(c), await cuerpo(c, EdicionLink)));
export const eliminarLink = async (c: C) => c.json(await links.eliminarLink(conectar(c.env), idDe(c)));
export const ordenarLinks = async (c: C) => c.json(await links.ordenarLinks(conectar(c.env), (await cuerpo(c, OrdenLinks)).ids));
export async function subirLogoDeLinks(c: C) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ErrorApp(400, 'Se esperaba un formulario con el archivo del logo.');
  return c.json(await links.subirLogoLinks(c.env.IMAGENES, c.env.DB, form), 201);
}
export const quitarLogoDeLinks = async (c: C) => c.json(await links.quitarLogoLinks(c.env.IMAGENES, c.env.DB));
