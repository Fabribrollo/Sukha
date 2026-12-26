// Piezas compartidas por las pantallas del panel hechas con Preact (Cobrar, Llegó mercadería, Etiquetas).
import { Minus, Plus } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { urlFoto } from '../../lib/formato';

// Una variante, como la devuelve GET /api/admin/stock.
export type Variante = { id: number; producto_id: number; nombre: string; talle: string | null; color: string | null; hex: string | null; sku: string; stock: number; precio_centavos: number; foto: string | null };

export const Foto = ({ clave, class: clase }: { clave: string | null; class: string }) =>
  clave ? <img src={urlFoto(clave, 'chico')} alt="" loading="lazy" class={`foto-prenda ${clase}`} /> : <span class={`foto-prenda ${clase}`} />;

// Trabajo a la izquierda y resumen en la hoja de la derecha (igual que el slot «hoja» de Panel.astro).
export const DosColumnas = ({ hoja, ancho, secciones, children }: { hoja: ComponentChildren; ancho: number; secciones?: boolean; children: ComponentChildren }) => (
  <div class="flex flex-1 max-lg:flex-col lg:gap-7">
    <div class="flex min-w-0 flex-1 flex-col gap-[18px] px-4 pt-5 pb-7 lg:pr-0 lg:pl-8">{children}</div>
    <aside class={`hoja px-4 pb-7 lg:w-(--hoja) lg:p-0 ${secciones ? 'lg:-mt-[77px]' : 'lg:-mt-[66px]'}`} style={{ '--hoja': `${ancho}px` }}>
      <div class="hoja-fija flex flex-col gap-4 lg:h-dvh lg:pt-7 lg:pr-8 lg:pb-7 lg:pl-7">{hoja}</div>
    </aside>
  </div>
);

// − 6 + con el número editable.
export function Cantidad({ valor, nombre, alCambiar, minimo = 0, maximo = 9999, grande }: { valor: number; nombre: string; alCambiar: (n: number) => void; minimo?: number; maximo?: number; grande?: boolean }) {
  const pon = (n: number) => alCambiar(Math.max(minimo, Math.min(maximo, n)));
  const boton = `flex flex-none cursor-pointer items-center justify-center bg-gray-100 hover:bg-[#ebe8e2] disabled:cursor-not-allowed disabled:opacity-40 ${grande ? 'size-11 rounded-xl' : 'size-10 rounded-[11px]'}`;
  return (
    <span class={`flex items-center ${grande ? 'gap-1.5' : 'gap-1'}`}>
      <button type="button" aria-label={`Una menos: ${nombre}`} disabled={valor <= minimo} onClick={() => pon(valor - 1)} class={boton}><Minus class="size-[17px]" aria-hidden="true" /></button>
      <input
        aria-label={`Cantidad de ${nombre}`} inputMode="numeric" value={valor} onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => { const n = Number(e.currentTarget.value.replace(/\D/g, '')); pon(n); e.currentTarget.value = String(Math.min(maximo, n)); }}
        class={`border-[1.5px] border-gray-400 bg-white p-0 text-center text-lg font-extrabold focus:border-gray-900 focus:ring-0 ${grande ? 'h-11 w-[60px] rounded-xl' : 'h-10 w-[58px] rounded-[11px]'}`}
      />
      <button type="button" aria-label={`Una más: ${nombre}`} disabled={valor >= maximo} onClick={() => pon(valor + 1)} class={boton}><Plus class="size-[17px]" aria-hidden="true" /></button>
    </span>
  );
}

export async function buscarVariantes(q: string, signal?: AbortSignal): Promise<Variante[]> {
  const r = await fetch(`/api/admin/stock?${new URLSearchParams({ q })}`, { signal });
  if (!r.ok) throw new Error('No se pudo buscar. Probá de nuevo.');
  return (await r.json()).variantes;
}

// Resultados mientras se escribe. null = todavía no hay búsqueda.
export function useBusqueda(q: string) {
  const [lista, setLista] = useState<Variante[] | null>(null);
  useEffect(() => {
    if (!q.trim()) return setLista(null);
    const corte = new AbortController();
    const espera = setTimeout(() => buscarVariantes(q, corte.signal).then(setLista).catch(() => {}), 200);
    return () => (clearTimeout(espera), corte.abort());
  }, [q]);
  return lista;
}
