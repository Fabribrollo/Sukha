import type { Context } from 'hono';
import type { AppEnv } from '../config';
import * as ajustes from '../services/ajustes.service';
import { cuerpo, idDe } from '../utils/http';
import * as v from '../validations/ajustes.validation';

type C = Context<AppEnv>;

export const listarCuentas = async (c: C) => c.json(await ajustes.listarCuentas(c.env.DB));
export const crearCuenta = async (c: C) => c.json(await ajustes.crearCuenta(c.env.DB, await cuerpo(c, v.NuevaCuenta)), 201);
export const editarCuenta = async (c: C) => c.json(await ajustes.editarCuenta(c.env.DB, idDe(c), await cuerpo(c, v.EdicionCuenta)));
export const borrarCuenta = async (c: C) => c.json(await ajustes.borrarCuenta(c.env.DB, idDe(c)));
export const listarMedios = async (c: C) => c.json(await ajustes.listarMedios(c.env.DB));
export const cambiarMedio = async (c: C) => c.json(await ajustes.cambiarMedio(c.env.DB, idDe(c), (await cuerpo(c, v.EstadoMedio)).activo));
export const tablasDeLaCopia = async (c: C) => c.json(await ajustes.tablasDeLaCopia(c.env.DB));
export const parteDeLaCopia = async (c: C) => c.json(await ajustes.parteDeLaCopia(c.env.DB, c.req.param('tabla')!, Math.max(0, Math.trunc(Number(c.req.query('desde')) || 0))));
