import type { z } from 'zod';
import { hashContrasena } from '../utils/crypto';
import { ErrorApp, noEncontrado } from '../utils/errores';
import type { EdicionCuenta, NuevaCuenta } from '../validations/ajustes.validation';

// ───────────── Vendedoras ─────────────
// Todo pide rol = 'vendedora': desde acá nadie toca la cuenta de un administrador.

export const listarCuentas = async (d1: D1Database) =>
  (await d1.prepare("SELECT id, nombre, email, activo, ultimo_acceso_en FROM admin WHERE rol = 'vendedora' AND borrada = 0 ORDER BY id").all()).results;

const emailLibre = async (d1: D1Database, email: string, id = 0) => {
  if (await d1.prepare('SELECT 1 FROM admin WHERE email = ? AND id <> ?').bind(email, id).first()) throw new ErrorApp(409, 'Ya hay una cuenta con ese email.');
};

export async function crearCuenta(d1: D1Database, d: z.infer<typeof NuevaCuenta>) {
  await emailLibre(d1, d.email);
  return d1
    .prepare("INSERT INTO admin (nombre, email, hash_contrasena, activo, rol) VALUES (?, ?, ?, ?, 'vendedora') RETURNING id")
    .bind(d.nombre, d.email, await hashContrasena(d.contrasena), Number(d.activo))
    .first();
}

export async function editarCuenta(d1: D1Database, id: number, d: z.infer<typeof EdicionCuenta>) {
  if (d.email) await emailLibre(d1, d.email, id);
  const hash = d.contrasena ? await hashContrasena(d.contrasena) : null;
  const [r] = await d1.batch([
    d1
      .prepare(
        `UPDATE admin SET nombre = coalesce(?, nombre), email = coalesce(?, email), activo = coalesce(?, activo), hash_contrasena = coalesce(?, hash_contrasena)
          WHERE id = ? AND rol = 'vendedora' AND borrada = 0 RETURNING id`,
      )
      .bind(d.nombre ?? null, d.email ?? null, d.activo === undefined ? null : Number(d.activo), hash, id),
    // Con otra contraseña o sin permiso para entrar, se cierra lo que tenga abierto.
    d1.prepare("DELETE FROM sesion WHERE admin_id = ?1 AND ?2 AND EXISTS (SELECT 1 FROM admin WHERE id = ?1 AND rol = 'vendedora')").bind(id, Number(hash !== null || d.activo === false)),
  ]);
  if (!r.results.length) throw noEncontrado('la vendedora');
  return { ok: true };
}

export async function borrarCuenta(d1: D1Database, id: number) {
  const [r] = await d1.batch([
    d1.prepare("UPDATE admin SET borrada = 1, activo = 0, email = printf('borrada-%d@sukha.invalid', id), hash_contrasena = '' WHERE id = ? AND rol = 'vendedora' AND borrada = 0 RETURNING id").bind(id),
    d1.prepare('DELETE FROM sesion WHERE admin_id IN (SELECT id FROM admin WHERE id = ? AND borrada = 1)').bind(id),
  ]);
  if (!r.results.length) throw noEncontrado('la vendedora');
  return { ok: true };
}

// ───────────── Medios de pago del local ─────────────

export const listarMedios = async (d1: D1Database) => (await d1.prepare('SELECT id, nombre, es_efectivo, activo FROM medio_pago_local ORDER BY orden, id').all()).results;

export async function cambiarMedio(d1: D1Database, id: number, activo: boolean) {
  const fila = await d1
    .prepare('UPDATE medio_pago_local SET activo = ?2 WHERE id = ?1 AND (?2 = 1 OR EXISTS (SELECT 1 FROM medio_pago_local WHERE activo = 1 AND id <> ?1)) RETURNING id')
    .bind(id, Number(activo))
    .first();
  if (!fila) throw new ErrorApp(409, 'Tiene que quedar al menos un medio de pago.');
  return { ok: true };
}

// ───────────── Copia de seguridad ─────────────
// El navegador la baja de a partes y arma el archivo: así ninguna consulta pasa el tope de tiempo del plan gratis.
// Van todos los datos menos las sesiones abiertas y las contraseñas. Las fotos no están en la base.

const POR_PARTE = 500;
const SIN_COPIA = ['sesion'];

export const tablasDeLaCopia = async (d1: D1Database) =>
  (await d1.prepare("SELECT name AS nombre FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name <> 'd1_migrations' ORDER BY rootpage").all<{ nombre: string }>()).results
    .map((t) => t.nombre)
    .filter((t) => !SIN_COPIA.includes(t));

export async function parteDeLaCopia(d1: D1Database, tabla: string, desde: number) {
  // El nombre va dentro del SQL: solo se acepta uno que exista.
  if (!(await tablasDeLaCopia(d1)).includes(tabla)) throw noEncontrado('la tabla');
  // ponytail: OFFSET relee las filas anteriores; si una tabla pasa las 100.000, paginar por clave.
  const { results } = await d1.prepare(`SELECT * FROM "${tabla}" ORDER BY 1 LIMIT ${POR_PARTE} OFFSET ?`).bind(desde).all<Record<string, unknown>>();
  if (tabla === 'admin') for (const f of results) f.hash_contrasena = '';
  return { filas: results, sigue: results.length === POR_PARTE ? desde + POR_PARTE : null };
}
