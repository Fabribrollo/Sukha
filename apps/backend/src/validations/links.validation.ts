import { z } from 'zod';

// Botones de la página /links. El ícono es uno de la lista (la tienda los dibuja con SVG propios).
export const ICONOS_LINK = ['instagram', 'google', 'facebook', 'whatsapp', 'tiktok', 'tienda', 'ubicacion', 'email', 'personalizado'] as const;

// Lo que se escribe en el panel se completa solo: un email suelto pasa a mailto:, un número a wa.me y «www.…» a https.
export function normalizarUrl(crudo: string, icono?: string) {
  const v = crudo.trim();
  // Con esquema propio (o ruta) queda como está; si no es uno permitido, la validación lo rechaza.
  if (!v || /^([a-z][a-z0-9+.-]*:(?!\d)|\/)/i.test(v)) return v;
  if (icono === 'email' || /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v)) return `mailto:${v}`;
  if (icono === 'whatsapp' && /^\+?[\d\s()-]{6,20}$/.test(v)) return `https://wa.me/${v.replace(/\D/g, '')}`;
  return `https://${v}`;
}

// https, mailto, tel o una ruta de la tienda. Nunca javascript: ni data:.
const url = z
  .string()
  .max(500)
  .regex(/^(https:\/\/[^\s]+|http:\/\/[^\s]+|mailto:[^\s]+|tel:[^\s]+|\/(?!\/)[^\s\\]*)$/i, 'tiene que ser una dirección https, un email, un teléfono o una ruta de la tienda');
const titulo = z.string().trim().min(1, 'falta el título').max(60);
const icono = z.enum(ICONOS_LINK);
export const NuevoLink = z
  .object({ titulo, url: z.string().trim().min(1, 'falta la dirección'), icono: icono.default('personalizado'), activo: z.boolean().default(true) })
  .transform((l) => ({ ...l, url: normalizarUrl(l.url, l.icono) }))
  .pipe(z.object({ titulo: z.string(), url, icono, activo: z.boolean() }));

export const EdicionLink = z
  .object({ titulo: titulo.optional(), url: z.string().trim().min(1, 'falta la dirección').optional(), icono: icono.optional(), activo: z.boolean().optional() })
  .refine((l) => Object.keys(l).length > 0, 'no hay nada para cambiar');

export const OrdenLinks = z.object({ ids: z.array(z.number().int().positive()).min(1).max(100) });
export const UrlLink = url;
