// «Variantes» de la ficha: el stock en una tabla color × talle. «Talles y colores» suma o saca filas y columnas; si se saca un
// talle y se vuelve a poner, recupera su stock mientras no se guarde. Viaja con el formulario en el campo oculto «variantes»,
// que lleva solo lo que cambió. En la Carga rápida no hay formulario: avisa cada cambio con `alCambiar`, que recibe todas las celdas.
import { Check, Pencil, Plus } from 'lucide-preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { avisar } from '../../scripts/dialogo-panel';

type Opcion = { id: number | null; nombre: string; hex?: string | null };
type Cargada = { id: number; talleId: number | null; colorId: number | null; stock: number; activa: number };
type Celda = { talleId: number | null; colorId: number | null; stock: number };
export type Datos = { talles: Opcion[]; colores: Opcion[]; variantes: Cargada[]; alCambiar?: (celdas: Celda[]) => void; alCrear?: (ruta: string, o: Opcion) => void };

const clave = (talle: number | null, color: number | null) => `${talle}|${color}`;
const conOrden = (todos: Opcion[], elegidos: Set<number | null>) => todos.filter((o) => elegidos.has(o.id));
// Sin nada elegido de un lado, igual hay una fila (o una columna) para poder cargar el stock.
const NINGUNO: Opcion = { id: null, nombre: 'Única' };

export default function Variantes(datos: Datos) {
  const cargadas = new Map(datos.variantes.map((v) => [clave(v.talleId, v.colorId), v]));
  const activas = datos.variantes.filter((v) => v.activa);
  const inicial = (campo: 'talleId' | 'colorId') => new Set(activas.map((v) => v[campo]));
  const [talles, setTalles] = useState([...datos.talles, ...(inicial('talleId').has(null) ? [{ id: null, nombre: 'Sin talle' }] : [])] as Opcion[]);
  const [colores, setColores] = useState([...datos.colores, ...(inicial('colorId').has(null) ? [{ id: null, nombre: 'Sin color' }] : [])] as Opcion[]);
  const [t, setT] = useState(inicial('talleId'));
  const [c, setC] = useState(inicial('colorId'));
  // Lo que se ve en cada celda. Sin valor = esa combinación no existe.
  const [stock, setStock] = useState<Record<string, number | undefined>>(Object.fromEntries(activas.map((v) => [clave(v.talleId, v.colorId), v.stock])));
  const [abierto, setAbierto] = useState(!activas.length || !!datos.alCambiar);
  const oculto = useRef<HTMLInputElement>(null);

  const hay = t.size > 0 || c.size > 0;
  const columnas = t.size ? conOrden(talles, t) : hay ? [NINGUNO] : [];
  const filas = c.size ? conOrden(colores, c) : hay ? [NINGUNO] : [];
  const total = filas.reduce((n, f) => n + columnas.reduce((m, x) => m + (stock[clave(x.id, f.id)] ?? 0), 0), 0);

  // Al sumar un talle o un color, sus combinaciones arrancan en 0 (o con el stock que tenían).
  function cambiar(cual: 'talle' | 'color', id: number | null) {
    const antes = cual === 'talle' ? t : c;
    const despues = new Set(antes);
    if (!despues.delete(id)) {
      despues.add(id);
      const [ts, cs] = cual === 'talle' ? [new Set([id]), c.size ? c : new Set([null])] : [t.size ? t : new Set([null]), new Set([id])];
      const nuevas: Record<string, number> = {};
      for (const x of ts) for (const y of cs) { const k = clave(x, y); if (stock[k] === undefined) nuevas[k] = cargadas.get(k)?.stock ?? 0; }
      setStock({ ...stock, ...nuevas });
    }
    (cual === 'talle' ? setT : setC)(despues);
  }

  const enTabla = new Set(filas.flatMap((f) => columnas.map((x) => clave(x.id, f.id))).filter((k) => stock[k] !== undefined));
  const celdas = filas.flatMap((f) => columnas.flatMap((x) => {
    const k = clave(x.id, f.id);
    const v = cargadas.get(k);
    return !enTabla.has(k) || (v?.activa && v.stock === stock[k]) ? [] : [{ talleId: x.id, colorId: f.id, stock: stock[k], antes: v?.stock ?? 0 }];
  }));
  const quitar = activas.filter((v) => !enTabla.has(clave(v.talleId, v.colorId))).map((v) => v.id);
  const salida = JSON.stringify({ celdas, quitar });
  const todas = JSON.stringify(filas.flatMap((f) => columnas.flatMap((x) => { const n = stock[clave(x.id, f.id)]; return n === undefined ? [] : [{ talleId: x.id, colorId: f.id, stock: n }]; })));
  const visto = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (datos.alCambiar) {
      // La primera vez es lo que ya había.
      if (visto.current !== null && visto.current !== todas) datos.alCambiar(JSON.parse(todas));
      visto.current = todas;
      return;
    }
    const campo = oculto.current!;
    if (campo.value === salida) return;
    campo.value = salida;
    campo.dispatchEvent(new Event('change', { bubbles: true })); // avisa a la barra de guardado
  }, [salida, todas]);

  const grilla = { '--pc': `minmax(96px,1fr) repeat(${columnas.length}, minmax(66px,84px)) 56px`, '--cel': `96px repeat(${columnas.length}, minmax(64px,1fr))`, '--ancho': `${120 + columnas.length * 72}px` };
  return (
    <section class="overflow-hidden rounded-[18px] border border-gray-400 bg-white">
      {!datos.alCambiar && <input ref={oculto} type="hidden" name="variantes" defaultValue={'{"celdas":[],"quitar":[]}'} />}
      {!datos.alCambiar && <div class="flex min-h-[68px] items-center gap-2.5 bg-gray-100 py-3 pr-3 pl-[18px] max-lg:min-h-0 max-lg:p-1.5 max-lg:pl-3.5">
        <h2 class="text-lg font-bold max-lg:text-base">Variantes</h2>
        <span class="text-[15px] font-medium text-gray-500">{total}u</span>
        <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} class={`btn ml-auto ${abierto ? 'bg-gray-900 text-white' : 'bg-white hover:bg-gray-50'}`}>
          {abierto ? <><Check class="size-[18px]" aria-hidden="true" />Listo</> : <><Pencil class="size-[18px]" aria-hidden="true" />Talles y colores</>}
        </button>
      </div>}
      {abierto && (
        <div class={`flex flex-col gap-2.5 bg-gray-100 px-[18px] pb-3.5 ${datos.alCambiar ? 'pt-3' : ''}`}>
          <Chips titulo="Talles" ruta="talles" opciones={talles} elegidos={t} alTocar={(id) => cambiar('talle', id)} alCrear={(o) => { setTalles([...talles, o]); datos.alCrear?.('talles', o); cambiar('talle', o.id); }} />
          <Chips titulo="Colores" ruta="colores" opciones={colores} elegidos={c} alTocar={(id) => cambiar('color', id)} alCrear={(o) => { setColores([...colores, o]); datos.alCrear?.('colores', o); cambiar('color', o.id); }} />
        </div>
      )}
      {hay && (
        <div class="overflow-x-auto">
          <div class="variantes-fila min-h-10 border-t border-gray-300 max-lg:border-0" style={grilla}>
            <span class="justify-self-start text-sm font-semibold text-gray-500">Color</span>
            {columnas.map((x) => <span key={x.id} class="text-[15px] font-bold">{x.nombre}</span>)}
            <span class="justify-self-end text-sm font-semibold text-gray-500 max-lg:hidden">Total</span>
          </div>
          {filas.map((f) => (
            <div key={f.id} class="variantes-fila min-h-[63px] border-t border-gray-300 max-lg:min-h-[52px] max-lg:border-0 max-lg:last:pb-2" style={grilla}>
              <span class="flex items-center gap-2.5 justify-self-start text-[15px] font-semibold">{f.id !== null && <span class="size-[22px] flex-none rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: f.hex ?? '#fff' }} />}{f.nombre}</span>
              {columnas.map((x) => {
                const k = clave(x.id, f.id);
                return (
                  <input
                    key={x.id} aria-label={`Stock ${f.nombre} ${x.nombre}`} inputMode="numeric" autocomplete="off" maxLength={5} placeholder="–" value={stock[k] ?? ''} data-nivel={stock[k] === 0 ? 'cero' : stock[k] === 1 ? 'uno' : ''}
                    onFocus={(e) => e.currentTarget.select()}
                    onInput={(e) => {
                      const texto = e.currentTarget.value.replace(/\D/g, '');
                      // Vaciar una combinación que ya existe es dejarla en 0; una que no existe sigue sin existir.
                      const n = texto ? Number(texto) : cargadas.get(k)?.activa ? 0 : undefined;
                      setStock({ ...stock, [k]: n });
                      e.currentTarget.value = n === undefined ? '' : String(n);
                    }}
                    class="campo-stock h-11! w-[60px]! rounded-[10px]! text-[17px]! data-[nivel=cero]:border-[#a81e14]! max-lg:w-full! max-lg:text-xl! max-lg:font-extrabold max-lg:data-[nivel=uno]:bg-[#ffe9c2] max-lg:data-[nivel=uno]:text-[#7a4200]"
                  />
                );
              })}
              <span class="justify-self-end text-base font-bold max-lg:hidden">{columnas.reduce((n, x) => n + (stock[clave(x.id, f.id)] ?? 0), 0)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Chips({ titulo, ruta, opciones, elegidos, alTocar, alCrear }: { titulo: string; ruta: string; opciones: Opcion[]; elegidos: Set<number | null>; alTocar: (id: number | null) => void; alCrear: (o: Opcion) => void }) {
  const [nuevo, setNuevo] = useState<string | null>(null);
  async function crear() {
    const nombre = nuevo?.trim();
    setNuevo(null);
    if (!nombre) return;
    const igual = opciones.find((o) => o.nombre.toLowerCase() === nombre.toLowerCase());
    if (igual) { if (!elegidos.has(igual.id)) alTocar(igual.id); return; }
    const r = await fetch(`/api/admin/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nombre }) }).catch(() => null);
    const datos = await r?.json().catch(() => null);
    if (r?.ok && datos) alCrear(datos);
    else void avisar(datos?.error ?? 'No se pudo agregar. Probá de nuevo.');
  }
  return (
    <div class="flex items-start gap-2">
      <span class="w-[62px] flex-none pt-2.5 text-sm font-semibold text-gray-500">{titulo}</span>
      <div class="flex flex-wrap gap-1.5">
        {opciones.map((o) => (
          <button key={o.id} type="button" aria-pressed={elegidos.has(o.id)} onClick={() => alTocar(o.id)} class={`flex min-h-10 cursor-pointer items-center gap-2 rounded-[11px] px-[13px] text-[15px] font-bold ${elegidos.has(o.id) ? 'bg-gray-900 text-white' : 'bg-white hover:bg-gray-50'}`}>
            {ruta === 'colores' && o.id !== null && <span class="size-4 flex-none rounded-full shadow-[0_0_0_1px_#8f897e]" style={{ background: o.hex ?? '#fff' }} />}{o.nombre}
          </button>
        ))}
        {nuevo === null
          ? <button type="button" aria-label={ruta === 'talles' ? 'Agregar un talle' : 'Agregar un color'} title="Agregar otro" onClick={() => setNuevo('')} class="flex size-10 cursor-pointer items-center justify-center rounded-[11px] bg-white hover:bg-gray-50"><Plus class="size-[18px]" aria-hidden="true" /></button>
          : <input autoFocus ref={(e) => e?.focus()} aria-label={ruta === 'talles' ? 'Talle nuevo' : 'Color nuevo'} maxLength={30} value={nuevo} onInput={(e) => { e.stopPropagation(); setNuevo(e.currentTarget.value); }} onBlur={crear} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') setNuevo(null); }} class="h-10 w-28 rounded-[11px] border-[1.5px] border-gray-900 bg-white px-3 text-[15px] font-bold focus:ring-0" />}
      </div>
    </div>
  );
}
