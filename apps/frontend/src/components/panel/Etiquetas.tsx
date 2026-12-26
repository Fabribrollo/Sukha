// Etiquetas: las de una prenda (todo su stock o elegir cuáles) y las generales (lo último que llegó o buscar prendas).
import { Boxes, ListChecks, PackagePlus, Printer, Search } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { detalle } from '../../lib/cobro';
import { barras128 } from '../../lib/codigo128';
import { pesos } from '../../lib/formato';
import { Cantidad, DosColumnas, Foto, useBusqueda, type Variante } from './comun';

type ConCantidad = Variante & { cantidad: number };
const MAXIMO = 300; // por tanda: más que eso, el navegador tarda en armar la impresión
const imprimible = (v: Variante) => /^\d{6}$/.test(v.sku);
const cuantas = (n: number) => (n === 1 ? '1 etiqueta' : `${n} etiquetas`);

export default function Etiquetas({ base, prenda, fecha }: { base: ConCantidad[]; prenda?: boolean; fecha?: string }) {
  const [elegir, setElegir] = useState(!base.some((v) => v.cantidad));
  const [elegidas, setElegidas] = useState<ConCantidad[]>([]);
  const [q, setQ] = useState('');
  const [precio, setPrecio] = useState(true);
  const encontradas = useBusqueda(q);

  const de = (v: Variante) => elegidas.find((e) => e.id === v.id)?.cantidad ?? 0;
  const poner = (v: Variante, cantidad: number) => setElegidas((es) => (es.some((e) => e.id === v.id) ? es.map((e) => (e.id === v.id ? { ...e, cantidad } : e)) : [...es, { ...v, cantidad }]));
  const candidatas: Variante[] = prenda ? base : [...elegidas.filter((e) => e.cantidad), ...(encontradas ?? []).filter((v) => !de(v))];
  const filas: ConCantidad[] = elegir ? candidatas.map((v) => ({ ...v, cantidad: de(v) })) : base.filter((v) => v.cantidad);
  const aImprimir = (elegir ? elegidas : base).filter((v) => v.cantidad && imprimible(v));
  const total = aImprimir.reduce((n, v) => n + v.cantidad, 0);
  const deBase = base.filter(imprimible).reduce((n, v) => n + v.cantidad, 0);
  const muestra = aImprimir[0] ?? filas.find(imprimible) ?? base.find(imprimible);
  const opcion = (activa: boolean) => `flex min-h-[84px] min-w-0 flex-1 cursor-pointer items-center gap-4 rounded-[18px] border-2 px-5 text-left disabled:cursor-not-allowed disabled:opacity-60 ${activa ? 'border-gray-900 bg-white' : 'border-transparent bg-gray-100'}`;
  const barras = muestra && barras128(muestra.sku);

  return (
    <DosColumnas ancho={460} secciones={!prenda} hoja={
      <>
        {muestra && barras && (
          <div class="flex flex-col gap-3.5 rounded-[20px] bg-gray-100 p-[22px]">
            <span class="text-lg leading-[1.2] font-bold">Así sale cada una</span>
            <div class="flex h-[270px] flex-col items-center gap-[3.6px] overflow-hidden rounded-[18px] border border-gray-300 bg-white px-[25px] py-[18px] text-center">
              <span class="line-clamp-2 text-[25px] leading-[1.2] font-bold">{muestra.nombre}</span>
              <span class="max-w-full truncate text-[23px] leading-[1.2] font-medium">{detalle(muestra)}</span>
              {precio && <span class="text-[30px] leading-[1.2] font-extrabold">{pesos(muestra.precio_centavos)}</span>}
              <svg viewBox={`0 0 ${barras.ancho} 10`} preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true" class="mt-[7px] min-h-0 w-[72%] flex-1">{barras.barras.map((b) => <rect key={b.x} x={b.x} y="0" width={b.ancho} height="10" />)}</svg>
              <span class="text-[23px] leading-[1.3] tracking-[0.15em]">{muestra.sku}</span>
            </div>
            <button type="button" role="switch" aria-checked={precio} onClick={() => setPrecio(!precio)} class="flex min-h-12 cursor-pointer items-center justify-between text-[15px] font-semibold">Mostrar el precio<span class={`flex h-7 w-[46px] items-center rounded-[14px] p-[3px] ${precio ? 'bg-success-500 justify-end' : 'bg-[#a39d92]'}`}><span class="size-[22px] rounded-full bg-white" /></span></button>
          </div>
        )}
        <span class="flex-1" />
        {total > MAXIMO && <p role="alert" class="bg-warning-50 text-warning-600 rounded-[14px] px-4 py-3 font-semibold">Se imprimen hasta {MAXIMO} por vez. Elegí menos y hacelo en dos tandas.</p>}
        <a
          href={total && total <= MAXIMO ? `/admin/etiquetas/imprimir?i=${aImprimir.map((v) => `${v.id}:${v.cantidad}`).join(',')}${precio ? '' : '&precio=no'}` : undefined} target="_blank" aria-disabled={!total || total > MAXIMO}
          class="flex min-h-[60px] flex-none items-center justify-center gap-2.5 rounded-2xl bg-brand-500 text-lg font-bold text-white hover:bg-brand-600 aria-disabled:bg-gray-100 aria-disabled:text-gray-500"
        ><Printer class="size-5" aria-hidden="true" />{!total ? 'Elegí cuántas' : prenda && !elegir ? 'Imprimir todo el stock' : `Imprimir ${cuantas(total)}`}</a>
      </>
    }>
      <div role="radiogroup" aria-label="Qué etiquetas imprimir" class="flex gap-3.5 max-sm:flex-col">
        <button type="button" role="radio" aria-checked={!elegir} disabled={!deBase} onClick={() => setElegir(false)} class={opcion(!elegir)}>
          {prenda ? <Boxes class="size-[26px] flex-none" aria-hidden="true" /> : <PackagePlus class="size-[26px] flex-none" aria-hidden="true" />}
          <span class="flex min-w-0 flex-col gap-[3px]"><span class="text-[17px] leading-[1.2] font-bold">{prenda ? 'Todo el stock' : 'Lo último que llegó'}</span><span class="leading-[1.2] font-medium text-gray-500">{cuantas(deBase)}{fecha && ` · ${fecha}`}</span></span>
        </button>
        <button type="button" role="radio" aria-checked={elegir} onClick={() => setElegir(true)} class={opcion(elegir)}>
          <ListChecks class="size-[26px] flex-none" aria-hidden="true" />
          <span class="flex min-w-0 flex-col gap-[3px]"><span class="text-[17px] leading-[1.2] font-bold">{prenda ? 'Elegir cuáles' : 'Elegir prendas'}</span><span class="leading-[1.2] font-medium text-gray-500">De a una o las que quieras</span></span>
        </button>
      </div>
      {elegir && !prenda && (
        <label class="flex h-[59px] flex-none items-center gap-3 rounded-[14px] border-[1.5px] border-gray-400 bg-white px-4 text-gray-500 focus-within:border-gray-900">
          <Search class="size-[21px] flex-none" aria-hidden="true" />
          <input value={q} onInput={(e) => setQ(e.currentTarget.value)} autoFocus aria-label="Buscá la prenda" placeholder="Buscá la prenda" autocomplete="off" class="min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-gray-900 placeholder:text-gray-500 focus:ring-0" />
        </label>
      )}
      {elegir && !prenda && encontradas?.length === 0 && <span class="font-medium text-gray-500">No hay prendas con ese nombre</span>}
      {filas.length > 0 && (
        <div class="border-b border-gray-300">
          <div class="flex min-h-[34px] items-center justify-between px-3 text-[13px] font-semibold text-gray-500"><span>{prenda ? 'Variante' : 'Prenda'}</span><span>Etiquetas</span></div>
          {filas.map((v) => (
            <div key={v.id} class="flex min-h-[66px] items-center gap-3.5 border-t border-gray-300 px-3 py-1">
              {prenda ? <span class="size-[22px] flex-none rounded-full border border-black/10" style={{ background: v.hex ?? '#fff' }} /> : <Foto clave={v.foto} class="h-[54px] w-11 rounded-[10px]" />}
              <span class="flex min-w-0 flex-1 flex-col gap-0.5"><span class="text-base font-bold">{prenda ? detalle(v) || 'Única' : v.nombre}</span>{!prenda && <span class="text-sm font-medium text-gray-500">{detalle(v)}</span>}</span>
              {!imprimible(v) ? <span class="text-error-600 text-sm font-semibold">El código {v.sku} no es de 6 números</span>
                : elegir ? <Cantidad grande valor={v.cantidad} maximo={MAXIMO} nombre={`etiquetas de ${v.nombre} ${detalle(v)}`} alCambiar={(n) => poner(v, n)} />
                : <span class="text-lg font-extrabold">{v.cantidad}</span>}
            </div>
          ))}
        </div>
      )}
    </DosColumnas>
  );
}
