// Cuentas del cobro en el local. El backend las repite y rechaza la venta si no coinciden (services/local.service.ts).
export type Prenda = {
  id: number; producto_id: number; nombre: string; talle: string | null; color: string | null; sku: string; stock: number;
  precio_centavos: number; marca: string | null; categoria: string | null; foto: string | null;
};
export type Medio = { id: number; nombre: string; es_efectivo: number };
export type Linea = { id: number; cantidad: number; descuento: number };

// Primero el descuento de cada prenda; sobre lo que queda, el de toda la venta.
export const netoLinea = (precio: number, l: Linea) => precio * l.cantidad - Math.round((precio * l.cantidad * l.descuento) / 100);
export const totalVenta = (netos: number[], descuento: number) => {
  const subtotal = netos.reduce((a, b) => a + b, 0);
  return subtotal - Math.round((subtotal * descuento) / 100);
};

// Con qué billetes suele pagar: los tres redondeos siguientes al total ($ 123.300 → 125.000, 130.000 y 140.000).
export const billetesPara = (total: number) =>
  [...new Set([5_000, 10_000, 20_000, 50_000, 100_000].map((p) => (Math.floor(total / (p * 100)) + 1) * p * 100))].sort((a, b) => a - b).slice(0, 3);

// "125.000", "$ 125000,50" → centavos. Vacío o ilegible → null.
export function leerMonto(texto: string) {
  const limpio = texto.replace(/[$\s.]/g, '').replace(',', '.');
  return /^\d{1,9}(\.\d{1,2})?$/.test(limpio) ? Math.round(Number(limpio) * 100) : null;
}
// Lo mismo, mostrado con puntos mientras se escribe.
export const escribirMonto = (texto: string) => {
  const [entero, ...decimales] = texto.replace(/[^\d,]/g, '').split(',');
  const miles = entero.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, '.');
  return decimales.length ? `${miles},${decimales.join('').slice(0, 2)}` : miles;
};

export const detalle = (p: { talle: string | null; color: string | null }) => [p.talle, p.color].filter(Boolean).join(' · ');
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Todas las palabras tienen que estar en el nombre, la marca o el código, en cualquier orden.
export const coincide = (p: Prenda, busqueda: string) => {
  const donde = sinAcentos(`${p.nombre} ${p.marca ?? ''} ${p.sku}`);
  return sinAcentos(busqueda).split(/\s+/).every((t) => donde.includes(t));
};
