import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { type AppEnv, COOKIE_SESION, conectar } from '../config';
import { CARRITO_VISIBLE } from '../services/carritos.service';
import { cerrarSesion, iniciarSesion } from '../services/auth.service';
import { Credenciales } from '../validations/auth.validation';

export async function login(c: Context<AppEnv>) {
  const datos = Credenciales.safeParse(await c.req.json().catch(() => null));
  const sesion = datos.success && (await iniciarSesion(conectar(c.env), datos.data.email, datos.data.contrasena));
  if (!sesion) return c.json({ error: 'Email o contraseña incorrectos.' }, 401);

  setCookie(c, COOKIE_SESION, sesion.token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    expires: sesion.vence,
  });
  return c.json({ ok: true });
}

export async function logout(c: Context<AppEnv>) {
  await cerrarSesion(conectar(c.env), getCookie(c, COOKIE_SESION)!);
  deleteCookie(c, COOKIE_SESION, { path: '/', secure: true }); // el prefijo __Host- exige Secure también al borrar
  return c.json({ ok: true });
}

// Quién está usando el panel. El frontend lo consulta en cada página para verificar la sesión.
export async function yo(c: Context<AppEnv>) {
  // Los números del menú (solo para el administrador): ventas online que esperan algo y carritos sin contactar.
  const pendientes =
    c.var.rol === 'administrador'
      ? `, (SELECT count(*) FROM pedido WHERE estado IN ('pendiente_pago', 'pagado', 'en_preparacion', 'a_revisar')) + (SELECT count(*) FROM solicitud_postventa WHERE estado = 'abierta') AS ventas_pendientes,
          (SELECT count(*) FROM carrito_abandonado WHERE estado = 'sin_contactar' AND ${CARRITO_VISIBLE}) AS carritos_pendientes`
      : '';
  return c.json(await c.env.DB.prepare(`SELECT nombre, email, rol${pendientes} FROM admin WHERE id = ?`).bind(c.var.adminId).first());
}
