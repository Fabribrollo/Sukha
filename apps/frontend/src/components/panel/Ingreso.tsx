// Llegó mercadería: se escanea o busca cada prenda, se anota cuántas llegaron y se suma todo junto al stock.
import { Check, ScanBarcode } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { detalle } from '../../lib/cobro';
import { buscarVariantes, Cantidad, DosColumnas, Foto, useBusqueda, type Variante } from './comun';

const FILA = 'lg:grid lg:grid-cols-[minmax(0,1fr)_80px_160px_80px] lg:gap-4 px-3 items-center';

export default function Ingreso({ distribuidores }: { distribuidores: string[] }) {
  const [filas, setFilas] = useState<(Variante & { llegaron: number })[]>([]);
  const [q, setQ] = useState('');
  const [aviso, setAviso] = useState('');
  const [distribuidor, setDistribuidor] = useState('');
  const [etiquetas, setEtiquetas] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const buscador = useRef<HTMLInputElement>(null);
  const guardado = useRef(false);
  const resultados = useBusqueda(q);
  const total = filas.reduce((n, f) => n + f.llegaron, 0);

  useEffect(() => buscador.current?.focus(), []);
  // Salir sin guardar pierde lo contado: el navegador pregunta.
  useEffect(() => {
    const salir = (e: BeforeUnloadEvent) => { if (filas.length && !guardado.current) e.preventDefault(); };
    addEventListener('beforeunload', salir);
    return () => removeEventListener('beforeunload', salir);
  }, [filas]);

  const poner = (id: number, llegaron: number) => setFilas((fs) => (llegaron ? fs.map((f) => (f.id === id ? { ...f, llegaron } : f)) : fs.filter((f) => f.id !== id)));
  function sumar(v: Variante) {
    setFilas((fs) => (fs.some((f) => f.id === v.id) ? fs.map((f) => (f.id === v.id ? { ...f, llegaron: f.llegaron + 1 } : f)) : [{ ...v, llegaron: 1 }, ...fs]));
    setQ(''); setAviso('');
    buscador.current?.focus();
  }
  // Enter, que también lo manda el lector al final del código.
  async function buscar(e: Event) {
    e.preventDefault();
    const texto = q.trim();
    if (!texto) return;
    try {
      const lista = await buscarVariantes(texto);
      const exacta = lista.find((v) => v.sku === texto) ?? (lista.length === 1 ? lista[0] : null);
      if (exacta) sumar(exacta);
      else if (!lista.length) { setAviso(`No hay ninguna prenda con «${texto}».`); setQ(''); }
    } catch (x) { setAviso((x as Error).message); }
  }
  async function guardar() {
    setEnviando(true); setAviso('');
    try {
      const r = await fetch('/api/admin/stock/ingresos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: filas.map((f) => ({ varianteId: f.id, cantidad: f.llegaron })), distribuidor: distribuidor.trim() || null }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'No se pudo guardar. Probá de nuevo.');
      guardado.current = true;
      location.href = etiquetas ? `/admin/etiquetas/imprimir?i=${filas.map((f) => `${f.id}:${f.llegaron}`).join(',')}` : '/admin/stock?ok';
    } catch (x) {
      setAviso(x instanceof TypeError ? 'No hay conexión. Fijate en Movimientos si se guardó antes de repetir.' : (x as Error).message);
      setEnviando(false);
    }
  }

  return (
    <DosColumnas ancho={420} hoja={
      <>
        <div class="flex flex-col gap-3.5 rounded-[20px] bg-gray-100 p-[22px]">
          <span class="text-base leading-[1.2] font-semibold text-gray-500">Llegaron</span>
          <span class="text-[84px] leading-none font-extrabold tracking-[-0.04em]">{total}</span>
          <span class="text-base leading-[1.2] font-medium text-gray-500">prendas, {filas.length === 1 ? '1 variante' : `${filas.length} variantes`}</span>
          <label class="flex flex-col gap-1.5 text-sm font-semibold text-gray-500">Distribuidor (opcional)
            <input list="distribuidores" maxLength={120} value={distribuidor} onInput={(e) => setDistribuidor(e.currentTarget.value)} class="campo font-semibold" />
            <datalist id="distribuidores">{distribuidores.map((d) => <option key={d} value={d} />)}</datalist>
          </label>
          <label class="flex min-h-12 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" checked={etiquetas} onChange={(e) => setEtiquetas(e.currentTarget.checked)} class="text-brand-500 focus:ring-brand-500/30 size-[22px] rounded border-gray-400" />Imprimir {total === 1 ? '1 etiqueta' : `${total} etiquetas`}</label>
        </div>
        <button type="button" disabled={!total || enviando} onClick={guardar} class="btn-grande flex-none"><Check class="size-6" aria-hidden="true" />{enviando ? 'Guardando…' : 'Sumar al stock'}</button>
      </>
    }>
      <form onSubmit={buscar} class="relative">
        <span class="flex h-[63px] items-center gap-3 rounded-[14px] border-[1.5px] border-gray-400 bg-white px-4 focus-within:border-gray-900">
          <ScanBarcode class="text-brand-500 size-[26px] flex-none" aria-hidden="true" />
          <input ref={buscador} value={q} onInput={(e) => (setQ(e.currentTarget.value), setAviso(''))} aria-label="Escaneá la etiqueta o buscá la prenda" placeholder="Escaneá la etiqueta o buscá la prenda" autocomplete="off" class="min-w-0 flex-1 border-0 bg-transparent p-0 text-lg placeholder:text-gray-500 focus:ring-0" />
        </span>
        {q.trim() && resultados && (
          <div class="absolute top-[69px] right-0 left-0 z-10 flex max-h-[420px] flex-col overflow-y-auto rounded-[14px] border border-gray-300 bg-white p-2 shadow-[0_8px_24px_rgba(30,28,25,0.18)]">
            {resultados.length === 0 && <span class="p-3 font-medium text-gray-500">No hay prendas con ese nombre</span>}
            {resultados.map((v) => (
              <button key={v.id} type="button" onClick={() => sumar(v)} class="flex min-h-[60px] flex-none cursor-pointer items-center gap-3 rounded-[10px] px-2 text-left hover:bg-gray-100">
                <Foto clave={v.foto} class="h-12 w-10 rounded-lg" />
                <span class="flex min-w-0 flex-1 flex-col gap-0.5"><span class="truncate text-base font-bold">{v.nombre}</span><span class="text-sm font-medium text-gray-500">{detalle(v)}</span></span>
                <span class="text-sm font-medium text-gray-500">{v.stock}u</span>
              </button>
            ))}
          </div>
        )}
      </form>
      {aviso && <p role="alert" class="bg-warning-50 text-warning-600 rounded-[14px] px-4 py-3 font-semibold">{aviso}</p>}
      {filas.length > 0 && (
        <div class="flex flex-col border-b border-gray-300">
          <div class={`${FILA} hidden min-h-[38px] text-[13px] font-semibold text-gray-500`}><span>Prenda</span><span>Había</span><span>Llegaron</span><span class="text-right">Quedan</span></div>
          {filas.map((f) => (
            <div key={f.id} class={`${FILA} flex min-h-20 flex-wrap gap-3 border-t border-gray-300 py-1.5`}>
              <span class="flex min-w-0 items-center gap-3.5 max-lg:w-full"><Foto clave={f.foto} class="h-[60px] w-12 rounded-[10px]" /><span class="flex min-w-0 flex-col gap-[3px]"><span class="text-base leading-[1.2] font-bold">{f.nombre}</span><span class="text-sm leading-[1.2] font-medium text-gray-500">{detalle(f)}</span></span></span>
              <span class="text-base font-semibold text-gray-500"><span class="lg:hidden">Había </span>{f.stock}</span>
              <Cantidad valor={f.llegaron} nombre={`${f.nombre} ${detalle(f)}`} alCambiar={(n) => poner(f.id, n)} />
              <span class="text-right text-xl font-extrabold max-lg:ml-auto"><span class="text-sm font-semibold text-gray-500 lg:hidden">Quedan </span>{f.stock + f.llegaron}</span>
            </div>
          ))}
        </div>
      )}
    </DosColumnas>
  );
}
