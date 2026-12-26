import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../config';
import { aCsv } from '../services/reportes.service';
import * as stock from '../services/stock.service';
import { ErrorApp } from '../utils/errores';
import { cuerpo } from '../utils/http';
import * as v from '../validations/stock.validation';

type C = Context<AppEnv>;

function filtro<T extends z.ZodType>(c: C, esquema: T): z.infer<T> {
  const f = esquema.safeParse(Object.fromEntries(Object.entries(c.req.query()).filter(([, x]) => x)));
  if (!f.success) throw new ErrorApp(400, 'Filtro inválido.');
  return f.data;
}

export const verStock = async (c: C) => c.json(await stock.verStock(c.env.DB, filtro(c, v.FiltroStock)));
export const ultimosMovimientos = async (c: C) => c.json(await stock.ultimosMovimientos(c.env.DB));
export const listarMovimientos = async (c: C) => c.json(await stock.listarMovimientos(c.env.DB, filtro(c, v.FiltroMovimientos)));
export const exportarMovimientos = async (c: C) => {
  // ponytail: 5.000 filas entran en el CPU del plan gratis; si no alcanza, se exporta por mes.
  const { movimientos } = await stock.listarMovimientos(c.env.DB, { ...filtro(c, v.FiltroMovimientos), pagina: 1 }, 5000);
  const filas = movimientos.map(({ id: _, foto: _f, tipo: _t, ...m }) => m);
  return c.body(aCsv(filas), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="movimientos.csv"' });
};
export const ultimoIngreso = async (c: C) => c.json(await stock.ultimoIngreso(c.env.DB));
export const ingresar = async (c: C) => {
  const { items, distribuidor } = await cuerpo(c, v.NuevoIngreso);
  return c.json(await stock.ingresar(c.env.DB, c.var.adminId, items, distribuidor), 201);
};
