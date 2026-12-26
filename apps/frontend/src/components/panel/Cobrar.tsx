// Cobrar en el local: armar la venta, elegir cómo paga y la confirmación. Las prendas se bajan una vez y se busca en el
// navegador; el precio, el stock y el total los vuelve a controlar el backend al confirmar.
import { ArrowLeft, Banknote, Check, ChevronDown, MessageCircle, Minus, Pencil, Plus, Printer, ScanBarcode, Split, Trash2, UserRoundPlus, X } from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { billetesPara, coincide, detalle, escribirMonto, leerMonto, netoLinea, totalVenta, type Linea, type Medio, type Prenda } from '../../lib/cobro';
import { enlaceWhatsapp, pesos } from '../../lib/formato';
import { Foto } from './comun';
import MedioIcono from './MedioIcono';

type Venta = { id: number; numero: string; total_centavos: number; pagos: { medio: string; monto_centavos: number }[] };
type Borrador = { clave: string; lineas: Linea[]; descuento: number; nombre: string; telefono: string };
const FILTROS = [['marca', 'Marca'], ['categoria', 'Categoría'], ['talle', 'Talle'], ['color', 'Color']] as const;
type Filtro = (typeof FILTROS)[number][0];

// La venta a medio armar queda en la pestaña: ir a mirar un producto y volver no la borra.
const GUARDADO = 'sukha-venta-local';
const nuevo = (): Borrador => ({ clave: crypto.randomUUID(), lineas: [], descuento: 0, nombre: '', telefono: '' });
function recuperar(prendas: Prenda[]): Borrador {
  try {
    const b = JSON.parse(sessionStorage.getItem(GUARDADO) ?? '') as Borrador;
    // Si mientras tanto se vendió algo por la web, se ajusta a lo que queda.
    const lineas = b.lineas.flatMap((l) => {
      const stock = prendas.find((p) => p.id === l.id)?.stock ?? 0;
      return stock > 0 ? [{ ...l, cantidad: Math.min(l.cantidad, stock) }] : [];
    });
    return { ...nuevo(), ...b, lineas };
  } catch {
    return nuevo();
  }
}

const tono = (activo: boolean) => (activo ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-900 hover:bg-[#ebe8e2]');

// Porcentajes a mano y un lápiz para escribir otro.
function Porcentajes({ opciones, valor, alElegir, clase, claseLapiz }: { opciones: number[]; valor: number; alElegir: (n: number) => void; clase: string; claseLapiz: string }) {
  const [otro, setOtro] = useState(false);
  const libre = !opciones.includes(valor);
  return (
    <>
      {opciones.map((n) => (
        <button key={n} type="button" aria-pressed={valor === n} onClick={() => (setOtro(false), alElegir(n))} class={`${clase} ${tono(valor === n)} cursor-pointer text-[15px] font-bold`}>{n}%</button>
      ))}
      {otro ? (
        <input
          aria-label="Otro porcentaje" inputMode="numeric" autoFocus placeholder="%" value={libre ? valor : ''}
          onInput={(e) => { const t = e.currentTarget.value.replace(/\D/g, ''); const n = Math.min(100, Number(t)); e.currentTarget.value = t && String(n); alElegir(n); }}
          onKeyDown={(e) => e.key === 'Enter' && setOtro(false)} onBlur={() => setOtro(false)}
          class={`${claseLapiz} border-[1.5px] border-gray-400 bg-white p-0 text-center text-[15px] font-bold focus:border-gray-900 focus:ring-0`}
        />
      ) : (
        <button type="button" aria-label="Otro porcentaje" title="Otro porcentaje" onClick={() => setOtro(true)} class={`${claseLapiz} ${tono(libre)} flex cursor-pointer items-center justify-center text-sm font-bold`}>
          {libre ? `${valor}%` : <Pencil class="size-[17px]" aria-hidden="true" />}
        </button>
      )}
    </>
  );
}

export default function Cobrar({ prendas: iniciales, medios }: { prendas: Prenda[]; medios: Medio[] }) {
  const [prendas, setPrendas] = useState(iniciales);
  const [b, setB] = useState<Borrador>(() => recuperar(iniciales));
  const [paso, setPaso] = useState<'venta' | 'pago'>('venta');
  const [listo, setListo] = useState<{ venta: Venta; vuelto: number; telefono: string } | null>(null);
  const [q, setQ] = useState('');
  const [filtros, setFiltros] = useState<Partial<Record<Filtro, string>>>({});
  const [abierto, setAbierto] = useState<string | null>(null); // qué ventanita está desplegada
  const [eligiendo, setEligiendo] = useState<Prenda[] | null>(null);
  const [aviso, setAviso] = useState('');
  const buscador = useRef<HTMLInputElement>(null);
  const ventana = useRef<HTMLDialogElement>(null);

  const porId = useMemo(() => new Map(prendas.map((p) => [p.id, p])), [prendas]);
  const lineas = b.lineas.flatMap((l) => { const p = porId.get(l.id); return p ? [{ ...l, p, neto: netoLinea(p.precio_centavos, l) }] : []; });
  const total = totalVenta(lineas.map((l) => l.neto), b.descuento);
  const unidades = lineas.reduce((n, l) => n + l.cantidad, 0);
  const cambiar = (d: Partial<Borrador>) => setB((x) => ({ ...x, ...d }));

  useEffect(() => { sessionStorage.setItem(GUARDADO, JSON.stringify(b)); }, [b]);
  useEffect(() => { if (eligiendo) ventana.current?.showModal(); else ventana.current?.close(); }, [eligiendo]);
  useEffect(() => { if (paso === 'venta' && !listo) buscador.current?.focus(); }, [paso, listo]);
  // Las ventanitas se cierran al tocar afuera o con Escape.
  useEffect(() => {
    const afuera = (e: Event) => { if (!(e.target as Element).closest?.('[data-ventanita]')) setAbierto(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(null); };
    document.addEventListener('pointerdown', afuera);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', afuera); document.removeEventListener('keydown', escape); };
  }, []);
  // El lector escribe como un teclado: si el foco quedó en un botón, lo que escanea igual va al buscador.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (paso !== 'venta' || listo || !/^\d$/.test(e.key) || e.ctrlKey || e.metaKey || (e.target as Element).closest?.('input, dialog')) return;
      e.preventDefault();
      setQ(e.key);
      buscador.current?.focus();
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [paso, listo]);

  const enVenta = (id: number) => b.lineas.find((l) => l.id === id)?.cantidad ?? 0;
  function sumar(p: Prenda, n = 1) {
    const cantidad = enVenta(p.id) + n;
    if (cantidad > p.stock) return setAviso(p.stock ? `De ${p.nombre} ${detalle(p)} ${p.stock === 1 ? 'queda 1' : `quedan ${p.stock}`}.` : `${p.nombre} ${detalle(p)} está agotada.`);
    setAviso('');
    setB((x) => ({
      ...x,
      lineas: cantidad <= 0 ? x.lineas.filter((l) => l.id !== p.id) : x.lineas.some((l) => l.id === p.id) ? x.lineas.map((l) => (l.id === p.id ? { ...l, cantidad } : l)) : [...x.lineas, { id: p.id, cantidad, descuento: 0 }],
    }));
  }

  const buscando = q.trim() !== '' || Object.values(filtros).some(Boolean);
  const productos = useMemo(() => {
    if (!buscando) return [];
    const grupos = new Map<number, Prenda[]>();
    for (const p of prendas) {
      if (FILTROS.some(([f]) => filtros[f] && p[f] !== filtros[f]) || (q.trim() && !coincide(p, q.trim()))) continue;
      grupos.set(p.producto_id, [...(grupos.get(p.producto_id) ?? []), p]);
    }
    return [...grupos.values()];
  }, [prendas, q, filtros, buscando]);

  function tocar(variantes: Prenda[]) {
    const quedan = variantes.filter((v) => v.stock > 0);
    if (quedan.length === 1) sumar(quedan[0]);
    else if (quedan.length) setEligiendo(variantes);
  }
  // Enter, que también lo manda el lector al final del código.
  function buscar(e: Event) {
    e.preventDefault();
    const codigo = q.trim();
    const exacta = prendas.find((p) => p.sku === codigo);
    if (exacta) { sumar(exacta); setQ(''); }
    else if (/^\d{6}$/.test(codigo)) { setAviso(`No hay ninguna prenda con el código ${codigo}.`); setQ(''); }
    else if (productos.length === 1) tocar(productos[0]);
  }

  if (listo) return <Cobrada {...listo} alSeguir={() => { setListo(null); setPaso('venta'); }} />;
  if (paso === 'pago')
    return (
      <Pago
        borrador={b} lineas={lineas} total={total} unidades={unidades} medios={medios} alVolver={() => setPaso('venta')}
        alCobrar={(venta, vuelto) => {
          setPrendas((ps) => ps.map((p) => ({ ...p, stock: p.stock - enVenta(p.id) })));
          setListo({ venta, vuelto, telefono: b.telefono });
          setB(nuevo()); setQ(''); setFiltros({});
          fetch('/api/admin/local/cobro').then((r) => (r.ok ? r.json() : null)).then((d) => d && setPrendas(d.prendas)).catch(() => {});
        }}
      />
    );

  return (
    <div class="flex flex-1 max-lg:flex-col lg:h-dvh">
      <section class="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:overflow-y-auto lg:px-6 lg:py-5">
        <h1 class="sr-only">Cobrar</h1>
        <form onSubmit={buscar} class="flex h-16 flex-none items-center gap-3.5 rounded-[14px] border-[1.5px] border-gray-400 bg-white px-4 focus-within:border-gray-900">
          <ScanBarcode class="text-brand-500 size-[26px] flex-none" aria-hidden="true" />
          <input ref={buscador} value={q} onInput={(e) => (setQ(e.currentTarget.value), setAviso(''))} aria-label="Nombre, marca o código" placeholder="Nombre, marca o código" autocomplete="off" enterkeyhint="search" class="min-w-0 flex-1 border-0 bg-transparent p-0 text-lg placeholder:text-gray-500 focus:ring-0" />
        </form>
        <div class="flex flex-none flex-wrap items-center gap-2">
          {FILTROS.map(([f, nombre]) => {
            const valor = filtros[f];
            const opciones = [...new Set(prendas.map((p) => p[f]).filter((x): x is string => Boolean(x)))];
            if (f !== 'talle') opciones.sort((a, z) => a.localeCompare(z, 'es'));
            return (
              <span key={f} class="relative" data-ventanita>
                <button
                  type="button" aria-label={`Filtrar por ${nombre.toLowerCase()}${valor ? `: ${valor}` : ''}`} aria-expanded={abierto === f} disabled={!opciones.length}
                  onClick={() => (valor ? setFiltros({ ...filtros, [f]: undefined }) : setAbierto(abierto === f ? null : f))}
                  class={`flex min-h-[46px] cursor-pointer items-center gap-2 rounded-[14px] pr-3.5 pl-4 text-[15px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${tono(Boolean(valor))}`}
                >
                  {valor ? `${nombre}: ${valor}` : nombre}
                  {valor ? <X class="size-[17px]" aria-hidden="true" /> : <ChevronDown class="size-[17px] text-gray-500" aria-hidden="true" />}
                </button>
                {abierto === f && (
                  <div class="absolute top-[52px] left-0 z-10 flex max-h-80 min-w-44 flex-col overflow-y-auto rounded-[14px] border border-gray-300 bg-white p-2 shadow-[0_8px_24px_rgba(30,28,25,0.18)]">
                    {opciones.map((o) => (
                      <button key={o} type="button" onClick={() => (setFiltros({ ...filtros, [f]: o }), setAbierto(null))} class="min-h-11 flex-none cursor-pointer rounded-[10px] px-3 text-left text-[15px] font-semibold whitespace-nowrap hover:bg-gray-100">{o}</button>
                    ))}
                  </div>
                )}
              </span>
            );
          })}
          {buscando && (
            <button type="button" class="btn btn-secundario ml-auto" onClick={() => { setQ(''); setFiltros({}); setAviso(''); buscador.current?.focus(); }}><X class="size-[18px]" aria-hidden="true" />Limpiar</button>
          )}
        </div>
        {aviso && <p role="alert" class="bg-warning-50 text-warning-600 rounded-[14px] px-4 py-3 font-semibold">{aviso}</p>}

        {!buscando ? (
          <div class="flex flex-1 flex-col items-center justify-center gap-[18px] pb-[60px] max-lg:hidden">
            <span class="flex size-28 items-center justify-center rounded-full bg-gray-100"><ScanBarcode class="text-brand-500 size-[52px]" strokeWidth={1.6} aria-hidden="true" /></span>
            <span class="text-[22px] leading-[1.2] font-bold">Escaneá o buscá una prenda</span>
          </div>
        ) : (
          <>
            <span role="status" class="text-[15px] leading-[1.2] font-semibold text-gray-500">{productos.length === 1 ? '1 prenda' : `${productos.length} prendas`}</span>
            <div class="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 xl:grid-cols-4">
              {/* ponytail: 60 tarjetas alcanzan para encontrar algo; si no aparece, se escribe más. */}
              {productos.slice(0, 60).map((vs) => {
                const [p] = vs;
                const en = vs.reduce((n, v) => n + enVenta(v.id), 0);
                const stock = vs.reduce((n, v) => n + v.stock, 0);
                return (
                  <button key={p.producto_id} type="button" disabled={!stock} onClick={() => tocar(vs)} class="flex min-w-0 cursor-pointer flex-col gap-[7px] text-left disabled:cursor-not-allowed">
                    <span class={`relative block w-full rounded-2xl ${en ? 'outline-brand-500 outline-[3px] outline-offset-2' : ''}`}>
                      <Foto clave={p.foto} class={`block h-44 w-full rounded-2xl ${stock ? '' : 'opacity-50'}`} />
                      {en > 0 ? <span class="chip bg-brand-500 absolute bottom-2 left-2 text-white">{en} en la venta</span>
                        : !stock ? <span class="chip bg-error-50 text-error-600 absolute bottom-2 left-2">Agotado</span>
                        : stock === 1 && <span class="chip absolute bottom-2 left-2 bg-[#ffc247]">Queda 1</span>}
                    </span>
                    <span class="w-full truncate text-[15px] leading-[1.2] font-semibold">{p.nombre}</span>
                    <span class="text-lg leading-[1.2] font-extrabold">{pesos(p.precio_centavos)}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <aside aria-label="Venta" class="hoja flex w-full flex-col p-4 max-lg:border-t max-lg:border-gray-300 lg:w-[420px] lg:px-6 lg:pt-5 lg:pb-6">
        <div class="relative flex items-center gap-1.5" data-ventanita>
          <h2 class="flex-1 text-[26px] font-extrabold">Venta</h2>
          <button type="button" class="btn btn-secundario max-w-44" aria-expanded={abierto === 'clienta'} onClick={() => setAbierto(abierto === 'clienta' ? null : 'clienta')}>
            <UserRoundPlus class="size-[18px] flex-none" aria-hidden="true" /><span class="truncate">{b.nombre || 'Clienta'}</span>
          </button>
          <button type="button" aria-label="Vaciar la venta" title="Vaciar la venta" disabled={!lineas.length} class="btn-icono disabled:opacity-40" onClick={() => setB(nuevo())}><Trash2 class="size-5" aria-hidden="true" /></button>
          {abierto === 'clienta' && (
            <form onSubmit={(e) => (e.preventDefault(), setAbierto(null))} class="absolute top-[52px] right-0 z-10 flex w-72 flex-col gap-2 rounded-[14px] border border-gray-300 bg-white p-3 shadow-[0_8px_24px_rgba(30,28,25,0.18)]">
              <input class="campo" aria-label="Nombre de la clienta" placeholder="Nombre" maxLength={100} autoFocus value={b.nombre} onInput={(e) => cambiar({ nombre: e.currentTarget.value })} />
              <input class="campo" aria-label="Teléfono de la clienta" placeholder="Teléfono" type="tel" maxLength={40} value={b.telefono} onInput={(e) => cambiar({ telefono: e.currentTarget.value })} />
              <button class="btn btn-tinta">Listo</button>
            </form>
          )}
        </div>
        <div class="min-h-0 flex-1 pt-1.5 lg:-mx-2 lg:overflow-y-auto lg:px-2">
          {lineas.map((l) => (
            <div key={l.id} class="relative flex items-center gap-3.5 border-b border-gray-300 py-3.5">
              <Foto clave={l.p.foto} class="h-20 w-16 rounded-xl" />
              <div class="flex min-w-0 flex-1 flex-col gap-[5px]">
                <span class="text-base leading-[1.2] font-bold">{l.p.nombre}</span>
                <span class="text-sm leading-[1.2] font-medium text-gray-500">{detalle(l.p)}</span>
                <span class="flex items-center gap-1">
                  <button type="button" aria-label={`Sacar uno de ${l.p.nombre}`} onClick={() => sumar(l.p, -1)} class="flex size-[34px] flex-none cursor-pointer items-center justify-center rounded-[10px] bg-gray-100 hover:bg-[#ebe8e2]">{l.cantidad === 1 ? <Trash2 class="size-4" aria-hidden="true" /> : <Minus class="size-4" aria-hidden="true" />}</button>
                  <span class="w-[26px] flex-none text-center font-extrabold">{l.cantidad}</span>
                  <button type="button" aria-label={`Sumar uno de ${l.p.nombre}`} disabled={l.cantidad >= l.p.stock} onClick={() => sumar(l.p)} class="flex size-[34px] flex-none cursor-pointer items-center justify-center rounded-[10px] bg-gray-100 hover:bg-[#ebe8e2] disabled:cursor-not-allowed disabled:opacity-40"><Plus class="size-4" aria-hidden="true" /></button>
                  <span class="ml-1" data-ventanita>
                    <button type="button" aria-label={`Descuento de ${l.p.nombre}${l.descuento ? `: ${l.descuento}%` : ''}`} aria-expanded={abierto === `d${l.id}`} onClick={() => setAbierto(abierto === `d${l.id}` ? null : `d${l.id}`)} class={`flex h-[34px] cursor-pointer items-center rounded-[10px] px-2.5 text-sm font-bold ${tono(l.descuento > 0)}`}>{l.descuento ? `− ${l.descuento}%` : 'Descuento'}</button>
                    {abierto === `d${l.id}` && (
                      <span role="group" aria-label={`Descuento de ${l.p.nombre}`} class="absolute top-[calc(100%-8px)] right-2 z-10 flex gap-1.5 rounded-[14px] border border-gray-300 bg-white p-2 shadow-[0_8px_24px_rgba(30,28,25,0.18)]">
                        <Porcentajes opciones={[0, 10, 20, 30]} valor={l.descuento} clase="h-11 w-[50px] rounded-[10px]" claseLapiz="h-11 w-11 rounded-[10px]" alElegir={(n) => cambiar({ lineas: b.lineas.map((x) => (x.id === l.id ? { ...x, descuento: n } : x)) })} />
                      </span>
                    )}
                  </span>
                </span>
              </div>
              <span class="flex flex-col items-end gap-0.5 whitespace-nowrap">
                {l.descuento > 0 && <s class="text-sm font-medium text-gray-500">{pesos(l.p.precio_centavos * l.cantidad)}</s>}
                <span class="text-lg leading-[1.2] font-extrabold">{pesos(l.neto)}</span>
              </span>
            </div>
          ))}
        </div>
        <div class="flex flex-col gap-3 max-lg:pt-4">
          <div class="flex items-center gap-1.5">
            <span class="flex-1 text-sm leading-[1.2] font-semibold whitespace-nowrap">Descuento<br />a toda la venta</span>
            <Porcentajes opciones={[0, 5, 10, 15]} valor={b.descuento} clase="min-h-10 min-w-12 rounded-[11px]" claseLapiz="h-10 w-10 rounded-[11px]" alElegir={(n) => cambiar({ descuento: n })} />
          </div>
          <div class="flex items-center gap-2">
            <span class="flex-1 text-lg font-bold">Total</span>
            <span class="text-[42px] leading-[1.2] font-extrabold tracking-[-0.03em]">{pesos(total)}</span>
          </div>
          <button type="button" disabled={!lineas.length} onClick={() => setPaso('pago')} class="btn-grande"><Banknote class="size-6" aria-hidden="true" />Cobrar</button>
        </div>
      </aside>

      <dialog ref={ventana} onClose={() => setEligiendo(null)} onClick={(e) => e.target === ventana.current && setEligiendo(null)} aria-label="Elegir talle y color" class="m-auto w-[calc(100%-2rem)] max-w-md rounded-[20px] p-0 backdrop:bg-gray-900/50">
        {eligiendo && (
          <div class="flex flex-col gap-1 p-5">
            <h2 class="pb-2 text-xl font-extrabold">{eligiendo[0].nombre}</h2>
            {eligiendo.map((v) => (
              <button key={v.id} type="button" disabled={enVenta(v.id) >= v.stock} onClick={() => (sumar(v), setEligiendo(null))} class="flex min-h-[52px] cursor-pointer items-center gap-3 border-b border-gray-300 px-1 text-left hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50">
                <span class="flex-1 text-base font-bold">{detalle(v) || v.sku}</span>
                <span class="text-sm font-medium text-gray-500">{v.stock ? `${v.stock}u` : 'Agotado'}</span>
              </button>
            ))}
          </div>
        )}
      </dialog>
    </div>
  );
}

type LineaVista = Linea & { p: Prenda; neto: number };
function Pago({ borrador: b, lineas, total, unidades, medios, alVolver, alCobrar }: { borrador: Borrador; lineas: LineaVista[]; total: number; unidades: number; medios: Medio[]; alVolver: () => void; alCobrar: (v: Venta, vuelto: number) => void }) {
  const [medio, setMedio] = useState(medios[0]);
  const [paga, setPaga] = useState(total); // con cuánto paga, en efectivo
  const [otro, setOtro] = useState('');
  const [partes, setPartes] = useState<Record<number, string> | null>(null); // pago dividido: monto escrito para cada medio
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const repartido = medios.map((m) => ({ medioId: m.id, montoCentavos: leerMonto(partes?.[m.id] ?? '') ?? 0 }));
  const suma = repartido.reduce((n, p) => n + p.montoCentavos, 0);
  const efectivo = !partes && medio.es_efectivo === 1 && total > 0;
  const diferencia = partes ? suma - total : efectivo ? paga - total : 0;
  const cierra = partes ? diferencia === 0 : diferencia >= 0;

  async function confirmar() {
    setEnviando(true);
    setError('');
    const pagos = !total ? [] : partes ? repartido.filter((p) => p.montoCentavos) : [{ medioId: medio.id, montoCentavos: total }];
    try {
      const r = await fetch('/api/admin/local/ventas', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          claveIdempotencia: b.clave, descuentoPorcentaje: b.descuento, pagos,
          items: lineas.map((l) => ({ varianteId: l.id, cantidad: l.cantidad, descuentoPorcentaje: l.descuento })),
          nombreCliente: b.nombre.trim() || null, telefonoCliente: b.telefono.trim() || null,
        }),
      });
      const datos = await r.json().catch(() => null);
      if (r.ok) return alCobrar(datos, efectivo ? diferencia : 0);
      setError(datos?.error ?? 'No se pudo guardar la venta. Probá de nuevo.');
    } catch {
      // La clave de la venta es la misma al reintentar: si había llegado, no se cobra dos veces.
      setError('No hay conexión. Probá de nuevo: no se cobra dos veces.');
    }
    setEnviando(false);
  }

  return (
    <div class="flex flex-1 max-lg:flex-col lg:h-dvh">
      <section class="flex min-w-0 flex-1 flex-col gap-6 p-4 lg:overflow-y-auto lg:px-14 lg:pt-5 lg:pb-8">
        <div class="flex items-center justify-between gap-2">
          <button type="button" onClick={alVolver} class="btn btn-secundario pl-3"><ArrowLeft class="size-5" aria-hidden="true" />Volver a la venta</button>
          {total > 0 && <button type="button" aria-pressed={!!partes} onClick={() => setPartes(partes ? null : {})} class={`btn ${partes ? 'btn-tinta' : 'btn-secundario'}`}><Split class="size-[18px]" aria-hidden="true" />Dividir el pago</button>}
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-lg leading-[1.2] font-semibold text-gray-500">A cobrar</span>
          <h1 class="text-[clamp(48px,14vw,84px)] leading-none font-extrabold tracking-[-0.04em]">{pesos(total)}</h1>
        </div>
        {partes ? (
          <div class="flex flex-col">
            {medios.map((m) => (
              <label key={m.id} class="flex min-h-[68px] items-center gap-3.5 border-b border-gray-300">
                <MedioIcono nombre={m.nombre} class="size-6 flex-none" />
                <span class="flex-1 text-[17px] font-bold">{m.nombre}</span>
                <input
                  aria-label={`Monto en ${m.nombre}`} inputMode="decimal" placeholder="$ 0" value={partes[m.id] ?? ''} class="campo w-44 text-right text-[17px] font-bold"
                  onInput={(e) => setPartes({ ...partes, [m.id]: (e.currentTarget.value = escribirMonto(e.currentTarget.value)) })}
                  // Al entrar a un campo vacío se propone lo que falta.
                  onFocus={(e) => { if (!partes[m.id] && suma && suma < total) { setPartes({ ...partes, [m.id]: escribirMonto(((total - suma) / 100).toFixed(2).replace('.', ',').replace(',00', '')) }); const i = e.currentTarget; setTimeout(() => i.select()); } }}
                />
              </label>
            ))}
          </div>
        ) : total > 0 && (
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {medios.map((m) => (
              <button key={m.id} type="button" aria-pressed={m.id === medio.id} onClick={() => setMedio(m)} class={`flex min-h-[104px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[18px] text-[17px] font-bold ${tono(m.id === medio.id)}`}>
                <MedioIcono nombre={m.nombre} class="size-[30px]" />{m.nombre}
              </button>
            ))}
          </div>
        )}
        {efectivo && (
          <div class="flex flex-col gap-3">
            <span class="text-lg leading-[1.2] font-bold">¿Con cuánto paga?</span>
            <div class="flex items-stretch gap-2.5 max-sm:flex-wrap">
              {[total, ...billetesPara(total)].map((n) => (
                <button key={n} type="button" aria-pressed={!otro && paga === n} onClick={() => (setOtro(''), setPaga(n))} class={`min-h-14 flex-1 cursor-pointer rounded-[14px] px-2 text-[17px] font-bold whitespace-nowrap ${tono(!otro && paga === n)}`}>{n === total ? 'Justo' : pesos(n)}</button>
              ))}
              <input aria-label="Otro monto" placeholder="Otro monto" inputMode="decimal" value={otro} onInput={(e) => { const t = (e.currentTarget.value = escribirMonto(e.currentTarget.value)); setOtro(t); setPaga(t ? leerMonto(t) ?? 0 : total); }} class="min-h-14 min-w-0 flex-[1.3] rounded-[14px] border-[1.5px] border-gray-400 bg-white px-4 text-[17px] font-bold placeholder:text-gray-500 focus:border-gray-900 focus:ring-0" />
            </div>
          </div>
        )}
        {(efectivo || partes) && (
          <div role="status" class={`flex flex-wrap items-center justify-between rounded-[22px] px-7 py-[22px] ${cierra ? 'bg-success-50 text-success-600' : 'bg-warning-50 text-warning-600'}`}>
            <span class="text-2xl leading-[1.2] font-bold">{diferencia < 0 ? 'Falta' : partes ? (diferencia ? 'Sobra' : 'Completo') : 'Vuelto'}</span>
            <span class="text-[clamp(36px,9vw,56px)] leading-[1.2] font-extrabold tracking-[-0.03em]">{pesos(partes && !diferencia ? total : Math.abs(diferencia))}</span>
          </div>
        )}
        <span class="flex-1"></span>
        {error && <p role="alert" class="bg-error-50 text-error-600 rounded-[14px] px-4 py-3 font-semibold">{error}</p>}
        <button type="button" disabled={!cierra || enviando} onClick={confirmar} class="btn-grande flex-none"><Check class="size-6" aria-hidden="true" />{enviando ? 'Guardando…' : 'Confirmar el pago'}</button>
      </section>
      <aside aria-label="Prendas de la venta" class="hoja w-full p-4 lg:w-[420px] lg:overflow-y-auto lg:px-6 lg:pt-5 lg:pb-6">
        <h2 class="min-h-11 text-xl font-bold">{unidades === 1 ? '1 prenda' : `${unidades} prendas`}</h2>
        {lineas.map((l) => (
          <div key={l.id} class="flex items-center justify-between gap-3 border-b border-gray-300 py-3">
            <div class="flex min-w-0 items-center gap-3.5">
              <Foto clave={l.p.foto} class="h-[70px] w-14 rounded-[10px]" />
              <span class="flex min-w-0 flex-col gap-[3px]">
                <span class="text-base leading-[1.2] font-bold">{l.p.nombre}</span>
                <span class="text-sm leading-[1.2] font-medium text-gray-500">{[l.cantidad > 1 && `${l.cantidad}u`, detalle(l.p), l.descuento > 0 && `${l.descuento}% menos`].filter(Boolean).join(' · ')}</span>
              </span>
            </div>
            <span class="flex flex-col items-end gap-0.5 whitespace-nowrap">
              {l.descuento > 0 && <s class="text-sm font-medium text-gray-500">{pesos(l.p.precio_centavos * l.cantidad)}</s>}
              <span class="text-base leading-[1.2] font-extrabold">{pesos(l.neto)}</span>
            </span>
          </div>
        ))}
        <div class="flex flex-col gap-2.5 pt-4">
          {b.descuento > 0 && <span class="flex justify-between gap-3 font-medium text-gray-500"><span>{b.descuento}% menos en toda la venta</span><span class="whitespace-nowrap">− {pesos(lineas.reduce((n, l) => n + l.neto, 0) - total)}</span></span>}
          <span class="flex items-baseline justify-between gap-3 text-lg font-extrabold"><span>Total</span><span class="whitespace-nowrap">{pesos(total)}</span></span>
        </div>
      </aside>
    </div>
  );
}

function Cobrada({ venta, vuelto, telefono, alSeguir }: { venta: Venta; vuelto: number; telefono: string; alSeguir: () => void }) {
  const medios = venta.pagos.map((p) => (p.medio === 'QR' ? 'QR' : p.medio.toLowerCase())).join(' y ');
  // Con código de país: sin él, WhatsApp no encuentra el número.
  const numero = telefono.replace(/\D/g, '').replace(/^0/, '');
  const mensaje = `¡Gracias por tu compra en Sukhä! Venta ${venta.numero}, total ${pesos(venta.total_centavos)}.`;
  return (
    <section class="flex flex-1 items-center justify-center p-4">
      <div class="flex w-full max-w-[480px] flex-col items-center gap-6 text-center">
        <span class="bg-success-50 text-success-600 flex size-24 items-center justify-center rounded-full"><Check class="size-[52px]" strokeWidth={3} aria-hidden="true" /></span>
        <div class="flex flex-col gap-1.5">
          <span class="text-lg leading-[1.2] font-semibold text-gray-500">{vuelto ? 'Dale de vuelto' : 'Cobraste'}</span>
          <h1 class="text-[clamp(48px,14vw,84px)] leading-none font-extrabold tracking-[-0.04em]">{pesos(vuelto || venta.total_centavos)}</h1>
        </div>
        <span class="text-[17px] leading-[1.2] font-medium text-gray-500">{vuelto ? `Cobraste ${pesos(venta.total_centavos)} en ${medios}` : medios && `en ${medios}`}</span>
        <div class="flex flex-wrap items-center justify-center gap-2.5">
          <a href={`/admin/ventas-local/${venta.id}/ticket`} target="_blank" class="btn btn-secundario"><Printer class="size-[18px]" aria-hidden="true" />Imprimir ticket</a>
          <a href={enlaceWhatsapp(numero && !numero.startsWith('54') ? `549${numero}` : numero, mensaje)} target="_blank" rel="noopener" class="btn btn-secundario"><MessageCircle class="size-[18px]" aria-hidden="true" />Mandar por WhatsApp</a>
        </div>
        <button type="button" autoFocus onClick={alSeguir} class="btn-grande mt-4"><ScanBarcode class="size-6" aria-hidden="true" />Nueva venta</button>
      </div>
    </section>
  );
}
