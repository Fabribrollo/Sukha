// El menú del panel, compartido por la barra lateral (computadora) y la pantalla «Más» (celular).
import { BadgePercent, ChartColumn, LayoutPanelTop, Mail, ReceiptText, ScanBarcode, Settings, Shirt, ShoppingBag, ShoppingCart, Truck, UsersRound, Wallet } from '@lucide/astro';

type Entrada = { href: string; nombre: string; icono: typeof Mail; numero?: 'ventas_pendientes' | 'carritos_pendientes'; tambien?: string[] };

export const PUNTO_DE_VENTA = 'Punto de venta';
export const GRUPOS: { nombre: string; items: Entrada[] }[] = [
  {
    nombre: PUNTO_DE_VENTA,
    items: [
      { href: '/admin/cobrar', nombre: 'Cobrar', icono: ScanBarcode },
      { href: '/admin/ventas-local', nombre: 'Ventas del local', icono: ReceiptText },
      { href: '/admin/caja', nombre: 'Caja', icono: Wallet },
    ],
  },
  {
    nombre: 'Tienda online',
    items: [
      { href: '/admin/pedidos', nombre: 'Ventas online', icono: ShoppingBag, numero: 'ventas_pendientes', tambien: ['/admin/solicitudes'] },
      { href: '/admin/carritos', nombre: 'Carritos abandonados', icono: ShoppingCart, numero: 'carritos_pendientes' },
      { href: '/admin/promociones', nombre: 'Descuentos', icono: BadgePercent, tambien: ['/admin/cupones'] },
      { href: '/admin/envios', nombre: 'Envíos', icono: Truck },
      { href: '/admin/portada', nombre: 'Diseño de la tienda', icono: LayoutPanelTop, tambien: ['/admin/cabecera', '/admin/textos', '/admin/links', '/admin/banners'] },
      { href: '/admin/emails', nombre: 'Emails', icono: Mail },
    ],
  },
  {
    nombre: 'Compartido',
    items: [
      { href: '/admin/productos', nombre: 'Productos', icono: Shirt, tambien: ['/admin/stock', '/admin/etiquetas', '/admin/categorias', '/admin/colecciones', '/admin/opciones', '/admin/buscadores'] },
      { href: '/admin/clientas', nombre: 'Clientas', icono: UsersRound },
      { href: '/admin/reportes', nombre: 'Reportes', icono: ChartColumn },
      { href: '/admin/configuracion', nombre: 'Ajustes', icono: Settings, tambien: ['/admin/redirecciones', '/admin/cuentas', '/admin/faltan'] },
    ],
  },
];

export const estaEn = (ruta: string, e: Pick<Entrada, 'href' | 'tambien'>) => [e.href, ...(e.tambien ?? [])].some((h) => ruta === h || ruta.startsWith(`${h}/`));
export const gruposPara = (rol: string) => (rol === 'administrador' ? GRUPOS : GRUPOS.filter((g) => g.nombre === PUNTO_DE_VENTA));
