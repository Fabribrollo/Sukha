import { z } from 'zod';

const contrasena = z.string().min(8, 'La contraseña tiene que tener al menos 8 letras o números.').max(200);
const cuenta = {
  nombre: z.string().trim().min(1, 'Escribí el nombre.').max(60),
  email: z.string().trim().toLowerCase().pipe(z.email('Ese email no parece válido.')),
  activo: z.boolean(),
};
export const NuevaCuenta = z.object({ ...cuenta, contrasena });
export const EdicionCuenta = z.object({ ...cuenta, contrasena: contrasena.optional() }).partial();
export const EstadoMedio = z.object({ activo: z.boolean() });
