import type { Context } from 'hono';
import type { AppEnv } from '../config';
import { leerConfiguracion } from '../services/configuracion.service';
import * as local from '../services/local.service';
import { aCsv } from '../services/reportes.service';
import { ErrorApp } from '../utils/errores';
import { cuerpo, idDe } from '../utils/http';
import * as v from '../validations/local.validation';

type C = Context<AppEnv>;

const filtro = (c: C) => {
  const f = v.FiltroVentas.safeParse(Object.fromEntries(Object.entries(c.req.query()).filter(([, x]) => x)));
  if (!f.success) throw new ErrorApp(400, 'Filtro inválido.');
  return f.data;
};

export const datosDeCobro = async (c: C) => c.json(await local.datosDeCobro(c.env.DB));
export const vender = async (c: C) => c.json(await local.vender(c.env.DB, c.var.adminId, await cuerpo(c, v.NuevaVentaLocal)), 201);
export const listarVentas = async (c: C) => c.json(await local.listarVentas(c.env.DB, filtro(c)));
// Con lo que dice el ticket: la vendedora lo imprime y no puede leer la configuración.
export const verVenta = async (c: C) => {
  const [venta, config] = await Promise.all([local.verVenta(c.env.DB, idDe(c)), leerConfiguracion(c.env.DB)]);
  return c.json({ ...venta, ticket: { mensaje: config.ticket_mensaje, ancho_mm: config.ticket_ancho_mm } });
};
export const anularVenta = async (c: C) => c.json(await local.anularVenta(c.env.DB, c.var.adminId, idDe(c), (await cuerpo(c, v.AnulacionLocal)).motivo));
export const verCaja = async (c: C) => {
  const caja = await local.verCaja(c.env.DB);
  return c.json({ caja, ultima: caja ? null : await local.dejadoEnCaja(c.env.DB), fondo_centavos: caja ? null : (await leerConfiguracion(c.env.DB)).caja_fondo_centavos });
};
export const listarCierres = async (c: C) => {
  const { desde, hasta } = filtro(c);
  return c.json({ cierres: await local.listarCierres(c.env.DB, desde, hasta) });
};
export const exportarCierres = async (c: C) => {
  const { desde, hasta } = filtro(c);
  const filas = (await local.listarCierres(c.env.DB, desde, hasta)).map((k) =>
    Object.fromEntries(Object.entries(k).filter(([n]) => n !== 'id').map(([n, x]) => (n.endsWith('_centavos') ? [n.replace('_centavos', ''), typeof x === 'number' ? x / 100 : x] : [n, x]))),
  );
  return c.body(aCsv(filas), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="cierres.csv"' });
};
export const abrirCaja = async (c: C) => c.json(await local.abrirCaja(c.env.DB, c.var.adminId, (await cuerpo(c, v.AperturaCaja)).aperturaCentavos), 201);
export const moverCaja = async (c: C) => c.json(await local.moverCaja(c.env.DB, c.var.adminId, await cuerpo(c, v.NuevoMovimientoCaja)), 201);
export const cerrarCaja = async (c: C) => c.json(await local.cerrarCaja(c.env.DB, c.var.adminId, await cuerpo(c, v.CierreCaja)));
