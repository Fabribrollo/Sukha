import { h, render } from 'preact';
import Variantes from '../components/panel/Variantes';
import { escribirMonto } from '../lib/cobro';
import { confirmar } from './dialogo-panel';
// Carga rápida de productos: una fila por prenda, solo para leer; al tocarla se despliega (una por vez) y ahí se edita todo,
// con la misma tabla de talles y colores de la ficha.
// Todo vive en el navegador: el borrador se guarda solo en IndexedDB (con las fotos ya achicadas) y recién se manda
// al servidor al tocar «Crear» (lote único: o se crean todos o ninguno), después se suben las fotos.
import { mejorar } from './combo';
import { ordenable } from './ordenable';
import { etiquetaMaterial } from './materiales';
import { recortarConEncuadre, type Encuadre } from './recorte';
import { aWebp } from './webp';

type Op = { id: number; nombre: string; hex?: string | null; corto?: string; padreId?: number | null };
type Foto = { id: string; subida?: boolean };
type Variante = { id: string; talleId: number | null; colorId: number | null; stock: string };
type Fila = {
  id: string;
  abierta: boolean;
  nombre: string;
  categoriaId: number | null;
  marcaId: number | null;
  precio: string;
  costo: string;
  peso: string;
  materialIds: number[];
  coleccionIds: number[];
  fotos: Foto[];
  variantes: Variante[];
  fotosColor: Record<number, Foto[]>;
  servidor?: { id: number; slug: string };
};
type Estado = { v: 2; filas: Fila[]; publicarYa: boolean; guardado: string };

const D = JSON.parse(document.querySelector('#datos-carga')!.textContent!) as { categorias: Op[]; marcas: Op[]; talles: Op[]; colores: Op[]; materiales: Op[]; colecciones: Op[] };
const q = <T extends HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const contenedor = q('[data-filas]');
const MAX_FOTOS = 10;

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const uid = () => crypto.randomUUID();
const porId = (lista: Op[], id: number | null) => lista.find((o) => o.id === id);

// ───────────── IndexedDB: borrador y fotos ─────────────
let bd: IDBDatabase | null = null;
const abrir = () =>
  new Promise<IDBDatabase | null>((listo) => {
    try {
      const r = indexedDB.open('sukha-carga-rapida', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('estado');
        r.result.createObjectStore('fotos');
      };
      r.onsuccess = () => listo(r.result);
      r.onerror = () => listo(null);
    } catch {
      listo(null);
    }
  });
const idb = <T>(tienda: string, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) =>
  new Promise<T | undefined>((listo) => {
    if (!bd) return listo(undefined);
    try {
      const r = f(bd.transaction(tienda, modo).objectStore(tienda));
      r.onsuccess = () => listo(r.result);
      r.onerror = () => listo(undefined);
    } catch {
      listo(undefined);
    }
  });

// `original`: la foto sin recortar (hasta 2000 px); falta en lo guardado por versiones anteriores.
type Blobs = { chico: Blob; mediano: Blob; grande: Blob; original?: Blob; encuadre?: Encuadre };
const miniaturas = new Map<string, string>();
const fotoGuardada = (id: string) => idb<Blobs>('fotos', 'readonly', (s) => s.get(id));
async function cargarMiniatura(id: string) {
  if (miniaturas.has(id)) return;
  const b = await fotoGuardada(id);
  if (b) miniaturas.set(id, URL.createObjectURL(b.chico));
}

// ───────────── Estado, historial y autoguardado ─────────────
let estado: Estado = { v: 2, filas: [], publicarYa: true, guardado: '' };
const historial: string[] = [];
let ultimoCambio = 0;
let temporizador: ReturnType<typeof setTimeout> | undefined;
let revisar = false;
let soloIncompletos = false;
let ocupado = false;
// Fotos preparándose: mientras haya, no se puede crear ni sumar otra prenda.
let preparando = 0;
// Mientras hay un borrador anterior sin resolver (continuar o descartar), no se lo pisa con la fila vacía.
let bloqueado = false;

const filaNueva = (): Fila => ({ id: uid(), abierta: true, nombre: '', categoriaId: null, marcaId: null, precio: '', costo: '', peso: '', materialIds: [], coleccionIds: [], fotos: [], variantes: [], fotosColor: {} });
const fotosDe = (f: Fila) => [...f.fotos, ...Object.values(f.fotosColor).flat()];
const contenido = (f: Fila) => Boolean(f.nombre || f.precio || f.categoriaId || f.marcaId || f.fotos.length || f.variantes.length || f.servidor);
const coloresDe = (f: Fila) => [...new Set(f.variantes.map((v) => v.colorId).filter((c): c is number => c !== null))];

async function guardarYa() {
  clearTimeout(temporizador);
  if (bloqueado) return;
  estado.guardado = new Date().toISOString();
  await idb('estado', 'readwrite', (s) => s.put(JSON.stringify(estado), 'borrador'));
  // Las fotos que ya no usa ninguna fila (ni el historial de deshacer) se borran del navegador.
  const todo = JSON.stringify(estado) + historial.join('');
  const guardadas = ((await idb<IDBValidKey[]>('fotos', 'readonly', (s) => s.getAllKeys())) ?? []) as string[];
  for (const id of guardadas.filter((k) => !todo.includes(k))) await idb('fotos', 'readwrite', (s) => s.delete(id));
  q('[data-guardado]').textContent = bd ? 'Guardado recién' : 'Este navegador no puede guardar el borrador';
}
const programarGuardado = () => {
  clearTimeout(temporizador);
  temporizador = setTimeout(guardarYa, 500);
};
function cambio(f: () => void, estructural = false) {
  const ahora = Date.now();
  if (estructural || ahora - ultimoCambio > 1500) {
    historial.push(JSON.stringify(estado.filas));
    if (historial.length > 50) historial.shift();
  }
  ultimoCambio = estructural ? 0 : ahora;
  f();
  q<HTMLButtonElement>('[data-deshacer]').disabled = false;
  actualizarResumen();
  programarGuardado();
}

// ───────────── Validación ─────────────
const aCentavos = (t: string) => {
  const s = t.trim().replace(/[\s$]/g, '');
  if (!s) return null;
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};
const stockDe = (v: Variante) => {
  const n = Number(v.stock || 0);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
};

type Problema = { campo: string; texto: string; corto: string; grave: boolean };
// Lo grave impide crear la prenda; lo demás solo hace que no se vea todavía en la tienda (se crea igual).
function problemas(f: Fila): Problema[] {
  const p: Problema[] = [];
  // Una fila vacía no se crea ni se marca en rojo.
  if (f.servidor || !contenido(f)) return p;
  if (!f.nombre.trim()) p.push({ campo: 'nombre', texto: 'Falta el nombre.', corto: 'nombre', grave: true });
  if (!f.categoriaId) p.push({ campo: 'categoria', texto: 'Falta la categoría.', corto: 'categoría', grave: true });
  if (!aCentavos(f.precio)) p.push({ campo: 'precio', texto: 'Falta el precio.', corto: 'precio', grave: true });
  if (f.peso.trim() && !(Number.isInteger(Number(f.peso)) && Number(f.peso) > 0)) p.push({ campo: 'peso', texto: 'El peso va en gramos, con un número entero.', corto: 'el peso', grave: true });
  if (!f.variantes.length) p.push({ campo: 'variantes', texto: 'Elegí al menos un talle o un color.', corto: 'talles', grave: true });
  if (!estado.publicarYa) return p;
  if (!f.fotos.length) p.push({ campo: 'fotos', texto: 'Sin foto no se ve en la tienda.', corto: 'foto', grave: false });
  if (f.variantes.length && !stockTotal(f)) p.push({ campo: 'variantes', texto: 'Sin stock no se ve en la tienda.', corto: 'stock', grave: false });
  return p;
}
const stockTotal = (f: Fila) => f.variantes.reduce((s, v) => s + (stockDe(v) || 0), 0);

// ───────────── Dibujo ─────────────
const selector = (attrs: string, lista: Op[], elegido: number | null, vacio: string | null, crear: string, rojo = false) =>
  `<select ${attrs} data-crear="${crear}" class="campo${rojo ? ' border-error-500' : ''}">${vacio === null ? '<option value="" disabled selected></option>' : `<option value="">${esc(vacio)}</option>`}${lista.map((o) => `<option value="${o.id}" ${o.hex ? `data-hex="${esc(o.hex)}"` : ''} ${o.id === elegido ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>`;
const svg = (d: string, clase = 'size-5') => `<svg class="${clase}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONOS = {
  borrar: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/>',
  flecha: '<path d="m6 9 6 6 6-6"/>',
  copiar: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  fotoMas: '<path d="M16 5h6M19 2v6M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  foto: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  listo: '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
};
const punto = (c?: Op) => (c ? `<span class="size-4 shrink-0 rounded-full border border-gray-200" style="background:${esc(c.hex ?? 'transparent')}" aria-hidden="true"></span>` : '');
const campo = (etiqueta: string, control: string) => `<div class="min-w-0"><span class="etiqueta">${etiqueta}</span>${control}</div>`;
const pesos = (t: string) => (aCentavos(t) ? `$ ${escribirMonto(t)}` : '');

const miniatura = (foto: Foto, destino: string, bloqueada: boolean, tam = 'size-20', principal = false) =>
  `<span data-id="${foto.id}" class="relative inline-block${bloqueada ? '' : ' cursor-grab'}"><img src="${miniaturas.get(foto.id) ?? ''}" alt="" ${bloqueada ? '' : `data-accion="foto-reencuadrar" data-foto="${foto.id}" title="Reencuadrar la foto"`} class="${tam} rounded-xl border border-gray-200 object-cover${bloqueada ? '' : ' cursor-pointer'}" />${principal ? '<span class="absolute bottom-1 left-1 rounded-full bg-gray-900/80 px-1.5 text-[11px] font-medium text-white">Principal</span>' : ''}${bloqueada ? '' : `<button type="button" data-accion="foto-quitar" data-foto="${foto.id}" data-destino="${destino}" class="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-gray-800 text-white hover:bg-gray-900" title="Quitar foto" aria-label="Quitar foto">×</button>`}</span>`;
const botonFoto = (destino: string, tam: string, texto: string) =>
  `<label class="hover:border-brand-300 hover:bg-brand-25 hover:text-brand-600 flex ${tam} shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 text-gray-500 transition" title="Elegí fotos o soltalas acá">${svg(ICONOS.mas)}${texto ? `<span class="text-xs font-medium">${texto}</span>` : ''}<input type="file" accept="image/*" multiple data-foto-para="${destino}" class="sr-only" /></label>`;

// Cómo está la prenda: lista, lo que le falta, o ya creada.
function insignia(f: Fila, ps: Problema[]) {
  if (f.servidor) return '<span class="chip bg-success-50 text-success-600">Creada</span>';
  if (!contenido(f)) return '';
  if (!ps.length) return `<span title="Lista" class="text-success-500">${svg(ICONOS.listo, 'size-[22px]')}<span class="sr-only">Lista</span></span>`;
  return `<span class="chip bg-[#ffe9c2] text-[#7a4200]" title="${esc(ps.map((p) => p.texto).join(' '))}">${ps.length === 1 ? `Falta ${ps[0].corto}` : `Faltan ${ps.length}`}</span>`;
}
// «S M L · Verde», o cuántos colores si son más de dos.
function resumenVariantes(f: Fila) {
  const talles = D.talles.filter((t) => f.variantes.some((v) => v.talleId === t.id)).map((t) => t.nombre).join(' ');
  const colores = D.colores.filter((c) => f.variantes.some((v) => v.colorId === c.id)).map((c) => c.nombre);
  return [talles, colores.length > 2 ? `${colores.length} colores` : colores.join(' y ')].filter(Boolean).join(' · ');
}
const chips = (ids: number[], lista: Op[], campoChip: string, atributo: string) => `<div class="flex flex-wrap gap-2 empty:hidden">${ids.map((id) => porId(lista, id)).filter(Boolean).map((m) => etiquetaMaterial(String(m!.id), m!.nombre, campoChip).replace('data-quitar-chip', atributo)).join('')}</div>`;
// Fotos de cada color de la prenda (en la tienda, al elegir el color se ven las suyas).
const fotosDeColores = (f: Fila) =>
  coloresDe(f)
    .map((id) => {
      const lista = f.fotosColor[id] ?? [];
      return `<div class="flex flex-col gap-1.5"><span class="etiqueta mb-0!">${punto(porId(D.colores, id))}${esc(porId(D.colores, id)?.nombre ?? '')}</span><div data-zona="${id}" class="flex flex-wrap items-center gap-2">${lista.map((x) => miniatura(x, String(id), false, 'h-20 w-16')).join('')}${lista.length >= MAX_FOTOS ? '' : botonFoto(String(id), 'h-20 w-16', '')}</div></div>`;
    })
    .join('');

function htmlFila(f: Fila) {
  const ps = problemas(f);
  const rojo = (c: string) => (revisar && ps.some((p) => p.campo === c && p.grave) ? ' border-error-500!' : '');
  const portada = f.fotos[0];
  const categoria = porId(D.categorias, f.categoriaId);
  const abierta = f.abierta && !f.servidor;
  const cabecera = `<button type="button" data-accion="abrir" data-cabecera aria-expanded="${abierta}" ${f.servidor ? 'disabled' : ''} class="carga-fila group min-h-[76px] w-full cursor-pointer text-left enabled:hover:bg-gray-50 aria-expanded:bg-gray-100! disabled:cursor-default">
    ${portada ? `<img src="${miniaturas.get(portada.id) ?? ''}" alt="" class="h-15 w-12 rounded-[10px] object-cover" />` : `<span class="flex h-15 w-12 items-center justify-center rounded-[10px] bg-[#e6e2da] text-gray-500">${svg(ICONOS.foto)}</span>`}
    <span class="truncate text-base font-bold${f.nombre ? '' : ' text-gray-500'}">${esc(f.nombre || 'Prenda nueva')}</span>
    <span class="truncate text-[15px] font-medium">${esc(categoria ? (categoria.corto ?? categoria.nombre) : 'Sin categoría')}</span>
    <span class="text-base font-bold">${esc(pesos(f.precio))}</span>
    <span class="text-[15px] font-medium text-gray-500">${esc(pesos(f.costo))}</span>
    <span class="truncate text-[15px] font-medium">${esc(resumenVariantes(f))}</span>
    <span class="text-base font-bold">${f.variantes.length ? `${stockTotal(f)}u` : ''}</span>
    <span class="flex">${insignia(f, ps)}</span>
    <span class="flex size-9 items-center justify-center rounded-[11px] bg-gray-100 transition group-aria-expanded:rotate-180 group-aria-expanded:bg-white${f.servidor ? ' invisible' : ''}">${svg(ICONOS.flecha, 'size-[19px]')}</span>
  </button>`;
  if (!abierta) return articulo(f, ps, cabecera);

  const entrada = (c: string, valor: string, extra: string) => `<input data-c="${c}" value="${esc(valor)}" class="carga-campo${rojo(c)}" ${extra} />`;
  const cuerpo = `<div class="flex flex-col gap-3.5 bg-gray-100 px-3 pt-1 pb-4 lg:pl-[74px]">
    <div class="carga-campos">
      ${campo('Nombre', entrada('nombre', f.nombre, 'aria-label="Nombre" maxlength="120" autocomplete="off"'))}
      ${campo('Categoría', selector('data-c="categoria" aria-label="Categoría"', D.categorias, f.categoriaId, null, '/api/admin/categorias', !!rojo('categoria')))}
      ${campo('Precio', entrada('precio', pesos(f.precio), 'aria-label="Precio" inputmode="decimal" placeholder="$" autocomplete="off"'))}
      ${campo('Costo', entrada('costo', pesos(f.costo), 'aria-label="Costo" inputmode="decimal" placeholder="$" autocomplete="off"'))}
      <label class="btn bg-white hover:bg-gray-50 focus-within:ring-2 focus-within:ring-gray-900">${svg(ICONOS.fotoMas, 'size-[18px]')}${portada ? 'Cambiar foto' : 'Agregar foto'}<input type="file" accept="image/*" data-foto-para="portada" class="sr-only" /></label>
    </div>
    <div data-variantes${rojo('variantes') ? ' class="ring-error-500 rounded-[18px] ring-2"' : ''}></div>
    <div class="flex flex-wrap items-start gap-2.5">
      <details data-mas class="min-w-0 flex-1"${masAbierto ? ' open' : ''}>
        <summary class="btn w-fit list-none bg-white hover:bg-gray-50">Más fotos y datos</summary>
        <div class="flex flex-col gap-4 pt-3.5">
          <div class="flex flex-wrap gap-x-6 gap-y-3">
            <div class="flex flex-col gap-1.5"><span class="etiqueta mb-0!">Fotos</span><div data-zona="principal" class="flex flex-wrap items-center gap-2">${f.fotos.map((x, i) => miniatura(x, 'principal', false, 'h-20 w-16', i === 0 && f.fotos.length > 1)).join('')}${f.fotos.length >= MAX_FOTOS ? '' : botonFoto('principal', 'h-20 w-16', '')}</div></div>
            <div data-fotos-color class="flex flex-wrap gap-x-6 gap-y-3">${fotosDeColores(f)}</div>
          </div>
          <div class="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            ${campo('Marca o distribuidor', selector('data-c="marca" data-placeholder="Solo la ves vos" aria-label="Marca"', D.marcas, f.marcaId, '', '/api/admin/marcas'))}
            ${campo('Peso en gramos', entrada('peso', f.peso, 'aria-label="Peso en gramos" inputmode="numeric" placeholder="Opcional" autocomplete="off"'))}
            ${campo('Materiales', `<div class="flex flex-col gap-2">${selector('data-agregar-material data-placeholder="Agregar…" aria-label="Agregar material"', D.materiales, null, null, '/api/admin/materiales')}${chips(f.materialIds, D.materiales, 'm', 'data-quitar-chip')}</div>`)}
            ${campo('Colecciones', `<div class="flex flex-col gap-2">${selector('data-agregar-coleccion data-placeholder="Agregar…" aria-label="Agregar colección"', D.colecciones, null, null, '/api/admin/colecciones')}${chips(f.coleccionIds, D.colecciones, 'k', 'data-quitar-coleccion')}</div>`)}
          </div>
        </div>
      </details>
      <button type="button" data-accion="duplicar" class="btn bg-white hover:bg-gray-50">${svg(ICONOS.copiar, 'size-[18px]')}Duplicar</button>
      <button type="button" data-accion="borrar" class="btn text-error-600 bg-white hover:bg-gray-50">${svg(ICONOS.borrar, 'size-[18px]')}Quitar</button>
    </div>
  </div>`;
  return articulo(f, ps, cabecera + cuerpo);
}
const articulo = (f: Fila, ps: Problema[], interior: string) => `<article data-fila="${f.id}" class="border-t border-gray-300" ${soloIncompletos && !ps.length ? 'hidden' : ''}>${interior}</article>`;
// «Más fotos y datos» queda como se dejó al pasar de una prenda a otra.
let masAbierto = false;
contenedor.addEventListener('toggle', (e) => (e.target as HTMLElement).matches('[data-mas]') && (masAbierto = (e.target as HTMLDetailsElement).open), true);

function dibujarFila(f: Fila) {
  const actual = contenedor.querySelector<HTMLElement>(`[data-fila="${f.id}"]`);
  const t = document.createElement('template');
  t.innerHTML = htmlFila(f).trim();
  const nueva = t.content.firstElementChild as HTMLElement;
  if (actual) actual.replaceWith(nueva);
  else contenedor.append(nueva);
  nueva.querySelectorAll<HTMLSelectElement>('select[data-crear]').forEach(mejorar);
  ordenarZonas(f, nueva);
  const tabla = nueva.querySelector('[data-variantes]');
  if (!tabla) return;
  render(
    h(Variantes, {
      talles: [...D.talles] as any,
      colores: [...D.colores] as any,
      variantes: f.variantes.map((v, i) => ({ id: i + 1, talleId: v.talleId, colorId: v.colorId, stock: stockDe(v) || 0, activa: 1 })),
      alCrear: (ruta, o) => void (ruta === 'talles' ? D.talles : D.colores).push(o as Op),
      alCambiar: (celdas) => {
        const antes = coloresDe(f).join();
        cambio(() => (f.variantes = celdas.map((v) => ({ id: uid(), talleId: v.talleId, colorId: v.colorId, stock: String(v.stock) }))));
        actualizarMarcas(f);
        if (coloresDe(f).join() === antes) return;
        const fotos = q('[data-fotos-color]', nueva);
        fotos.innerHTML = fotosDeColores(f);
        ordenarZonas(f, fotos);
      },
    }),
    tabla,
  );
}
const ordenarZonas = (f: Fila, donde: HTMLElement) => donde.querySelectorAll<HTMLElement>('[data-zona]').forEach((zona) => ordenable(zona, { asa: '[data-asa]', guardar: async () => reordenarFotos(f, zona) }));
// Las fotos se ordenan arrastrándolas, igual que en la edición de productos; la primera es la principal.
function reordenarFotos(f: Fila, zona: HTMLElement) {
  const lista = zona.dataset.zona === 'principal' ? f.fotos : f.fotosColor[Number(zona.dataset.zona)];
  const orden = [...zona.querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id);
  cambio(() => lista.sort((a, b) => orden.indexOf(a.id) - orden.indexOf(b.id)), true);
  redibujar(f);
}
async function dibujarTodo() {
  await Promise.all(estado.filas.flatMap((f) => fotosDe(f).map((x) => cargarMiniatura(x.id))));
  contenedor.replaceChildren();
  for (const f of estado.filas) dibujarFila(f);
  q<HTMLInputElement>('[data-publicar-ya]').checked = estado.publicarYa;
  actualizarResumen();
}
// Mientras algo se está preparando no se puede crear ni sumar otra prenda.
function actualizarBotones() {
  const espera = ocupado || preparando > 0;
  q<HTMLButtonElement>('[data-publicar]').disabled = espera || !estado.filas.some(contenido);
  q<HTMLButtonElement>('[data-agregar]').disabled = espera;
}
function actualizarResumen() {
  actualizarBotones();
  const n = estado.filas.filter(contenido).length;
  q('[data-publicar-texto]').textContent = n === 1 ? 'Crear 1 producto' : `Crear ${n || ''} productos`.replace('  ', ' ');
}
const redibujar = (f: Fila) => (dibujarFila(f), actualizarResumen());
const decir = (t: string, error = false) => {
  const m = q('[data-mensaje]');
  m.textContent = t;
  m.className = `text-sm empty:hidden ${error ? 'text-error-600 font-medium' : 'text-gray-600'}`;
};

// Una opción creada con «+ Agregar» en cualquier selector se suma a la lista, así aparece en las demás filas.
function recordarOpcion(select: HTMLSelectElement, lista: Op[]) {
  const id = Number(select.value);
  if (id && !porId(lista, id)) lista.push({ id, nombre: select.selectedOptions[0].text });
  return id || null;
}

// ───────────── Fotos ─────────────
async function agregarFotos(f: Fila, destino: string, archivos: File[]) {
  // «portada» cambia la primera foto; las demás zonas suman.
  const lista = destino === 'portada' || destino === 'principal' ? f.fotos : (f.fotosColor[Number(destino)] ??= []);
  const nuevas: Foto[] = [];
  preparando++;
  actualizarBotones();
  for (const archivo of archivos.filter((a) => a.type.startsWith('image/')).slice(0, destino === 'portada' ? 1 : MAX_FOTOS - lista.length)) {
    decir('Preparando fotos…');
    try {
      const blobs: Blobs = { chico: await aWebp(archivo, 400), mediano: await aWebp(archivo, 900), grande: await aWebp(archivo, 1600), original: await aWebp(archivo, 2000) };
      const id = uid();
      await idb('fotos', 'readwrite', (s) => s.put(blobs, id));
      miniaturas.set(id, URL.createObjectURL(blobs.chico));
      nuevas.push({ id });
    } catch (e) {
      decir(e instanceof Error ? e.message : 'No se pudo preparar una foto.', true);
    }
  }
  preparando--;
  if (nuevas.length) {
    cambio(() => (destino === 'portada' ? lista.splice(0, 1, ...nuevas) : lista.push(...nuevas)), true);
    decir('');
  }
  redibujar(f);
}

// ───────────── Eventos de la lista ─────────────
const filaDe = (el: Element) => estado.filas.find((f) => f.id === el.closest<HTMLElement>('[data-fila]')?.dataset.fila);

contenedor.addEventListener('input', (e) => {
  const c = e.target as HTMLInputElement;
  const f = filaDe(c);
  if (!f) return;
  if (c.dataset.c === 'precio' || c.dataset.c === 'costo') {
    const monto = escribirMonto(c.value);
    c.value = monto && `$ ${monto}`;
  }
  if (!c.dataset.c || !['nombre', 'precio', 'costo', 'peso'].includes(c.dataset.c)) return;
  cambio(() => (f[c.dataset.c as 'nombre'] = c.value));
  actualizarMarcas(f);
});
// Mientras se escribe, se actualizan la fila (nombre, precio, estado) y las marcas de error,
// sin redibujar los campos (así no se pierde el foco).
function actualizarMarcas(f: Fila) {
  const art = contenedor.querySelector<HTMLElement>(`[data-fila="${f.id}"]`);
  if (!art) return;
  const t = document.createElement('template');
  t.innerHTML = htmlFila(f).trim();
  art.querySelector('[data-cabecera]')?.replaceWith(t.content.querySelector('[data-cabecera]')!);
  if (!revisar) return actualizarResumen();
  const ps = problemas(f);
  for (const campo of ['nombre', 'precio', 'peso']) art.querySelector(`[data-c="${campo}"]`)?.classList.toggle('border-error-500!', ps.some((p) => p.campo === campo && p.grave));
  actualizarResumen();
}

contenedor.addEventListener('change', async (e) => {
  const c = e.target as HTMLInputElement & HTMLSelectElement;
  const f = filaDe(c);
  if (!f) return;
  if (c.dataset.c === 'categoria' || c.dataset.c === 'marca') {
    const esMarca = c.dataset.c === 'marca';
    const id = recordarOpcion(c, esMarca ? D.marcas : D.categorias);
    cambio(() => (esMarca ? (f.marcaId = id) : (f.categoriaId = id)));
    actualizarMarcas(f);
  } else if ('agregarColeccion' in c.dataset) {
    const id = recordarOpcion(c, D.colecciones);
    if (id && !f.coleccionIds.includes(id)) cambio(() => f.coleccionIds.push(id), true);
    redibujar(f);
  } else if ('agregarMaterial' in c.dataset) {
    const id = recordarOpcion(c, D.materiales);
    if (id && !f.materialIds.includes(id)) cambio(() => f.materialIds.push(id), true);
    redibujar(f);
  } else if (c.dataset.fotoPara) {
    const archivos = [...(c.files ?? [])];
    c.value = '';
    await agregarFotos(f, c.dataset.fotoPara, archivos);
  }
});

contenedor.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-accion], [data-quitar-chip], [data-quitar-coleccion]');
  const f = b && filaDe(b);
  if (!b || !f) return;
  const accion = b.dataset.accion;
  if (b.hasAttribute('data-quitar-coleccion')) {
    const id = Number(b.closest<HTMLElement>('[data-chip]')!.dataset.chip);
    cambio(() => (f.coleccionIds = f.coleccionIds.filter((m) => m !== id)), true);
    redibujar(f);
  } else if (b.hasAttribute('data-quitar-chip')) {
    const id = Number(b.closest<HTMLElement>('[data-chip]')!.dataset.chip);
    cambio(() => (f.materialIds = f.materialIds.filter((m) => m !== id)), true);
    redibujar(f);
  } else if (accion === 'abrir') {
    abrirFila(f, !f.abierta);
    programarGuardado();
  } else if (accion === 'borrar') {
    if (contenido(f) && !await confirmar('¿Quitar esta prenda de la carga?')) return;
    cambio(() => (estado.filas = estado.filas.filter((x) => x !== f)), true);
    if (!estado.filas.length) estado.filas.push(filaNueva());
    await dibujarTodo();
  } else if (accion === 'duplicar') {
    // Copia categoría, marca, precio, peso, materiales y variantes; el nombre y las fotos son de cada producto.
    const copia: Fila = { ...structuredClone(f), id: uid(), nombre: '', fotos: [], fotosColor: {}, servidor: undefined, abierta: true };
    copia.variantes = copia.variantes.map((v) => ({ ...v, id: uid() }));
    f.abierta = false;
    cambio(() => estado.filas.splice(estado.filas.indexOf(f) + 1, 0, copia), true);
    redibujar(f);
    dibujarFila(copia);
    contenedor.querySelector(`[data-fila="${f.id}"]`)?.after(contenedor.querySelector(`[data-fila="${copia.id}"]`)!);
    contenedor.querySelector<HTMLInputElement>(`[data-fila="${copia.id}"] [data-c="nombre"]`)?.focus();
  } else if (accion === 'foto-quitar') {
    const lista = b.dataset.destino === 'principal' ? f.fotos : f.fotosColor[Number(b.dataset.destino)];
    cambio(() => lista.splice(lista.findIndex((x) => x.id === b.dataset.foto), 1), true);
    redibujar(f);
  } else if (accion === 'foto-reencuadrar') {
    await reencuadrarFoto(f, b.dataset.foto!);
  }
});

// Una abierta por vez.
function abrirFila(f: Fila, si = true) {
  const otras = estado.filas.filter((x) => x !== f && x.abierta);
  for (const x of otras) x.abierta = false;
  f.abierta = si;
  [...otras, f].forEach(redibujar);
}

// Reencuadrar una foto del borrador: se abre el recorte (3:4, como se ve en la tienda) sobre la original guardada y se
// rehacen los tres tamaños. Las fotos de versiones anteriores, sin original, parten de la grande y solo se pueden achicar.
async function reencuadrarFoto(f: Fila, id: string) {
  const blobs = await fotoGuardada(id);
  if (!blobs) return decir('Se perdió la foto: agregala de nuevo.', true);
  const origen = blobs.original ?? blobs.grande;
  preparando++;
  actualizarBotones();
  try {
    const r = await recortarConEncuadre(new File([origen], 'foto.webp', { type: 'image/webp' }), { aspecto: 3 / 4, encuadre: blobs.original ? (blobs.encuadre ?? null) : null });
    if (!r) return;
    decir('Guardando el nuevo encuadre…');
    const nuevos: Blobs = { ...blobs, chico: await aWebp(r.archivo, 400), mediano: await aWebp(r.archivo, 900), grande: await aWebp(r.archivo, 1600), ...(blobs.original ? { encuadre: r.encuadre } : {}) };
    await idb('fotos', 'readwrite', (s) => s.put(nuevos, id));
    const vieja = miniaturas.get(id);
    miniaturas.set(id, URL.createObjectURL(nuevos.chico));
    if (vieja) URL.revokeObjectURL(vieja);
    cambio(() => {}, true);
    decir('');
    redibujar(f);
  } catch (e) {
    decir(e instanceof Error ? e.message : 'No se pudo reencuadrar la foto.', true);
  } finally {
    preparando--;
    actualizarBotones();
  }
}

// Soltar fotos sobre la zona punteada.
contenedor.addEventListener('dragover', (e) => (e.target as HTMLElement).closest('[data-zona]') && e.preventDefault());
contenedor.addEventListener('drop', async (e) => {
  const zona = (e.target as HTMLElement).closest<HTMLElement>('[data-zona]');
  const f = zona && filaDe(zona);
  if (!zona || !f || f.servidor || !e.dataTransfer?.files.length) return;
  e.preventDefault();
  await agregarFotos(f, zona.dataset.zona!, [...e.dataTransfer.files]);
});

// Pegar desde Excel o Google Sheets: varias celdas copiadas se reparten en filas y columnas, empezando en la celda donde se
// pega (o desde el botón «Pegar desde una planilla», en filas nuevas). Si la primera fila son los títulos, mandan ellos. Las
// marcas nuevas se crean solas.
const COLUMNAS = ['nombre', 'categoria', 'marca', 'precio', 'peso', 'costo'] as const;
async function pegar(texto: string, origen?: Fila, columna = 0) {
  let celdas = texto.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t').map((x) => x.trim()));
  const buscar = (lista: Op[], t: string) => lista.find((o) => normal(o.nombre) === normal(t)) ?? (() => { const l = lista.filter((o) => normal(o.nombre.split('›').pop()!) === normal(t)); return l.length === 1 ? l[0] : undefined; })();
  let columnas: (typeof COLUMNAS[number] | undefined)[] = COLUMNAS.slice(columna);
  const titulos = celdas[0].map((t) => COLUMNAS.find((c) => normal(t).startsWith(c)));
  if (titulos.includes('nombre') && titulos.filter(Boolean).length > 1) [columnas, celdas] = [titulos, celdas.slice(1)];
  try {
    const iMarca = columnas.indexOf('marca');
    for (const m of new Set(celdas.map((r) => r[iMarca]).filter(Boolean))) {
      if (buscar(D.marcas, m)) continue;
      const j = (await pedir('/api/admin/marcas', 'POST', { nombre: m })) as Op;
      D.marcas.push({ id: j.id, nombre: j.nombre });
    }
    const sinCategoria: string[] = [];
    cambio(() => {
      if (!origen) estado.filas = estado.filas.filter(contenido);
      const desde = origen ? estado.filas.indexOf(origen) : estado.filas.length;
      celdas.forEach((fila, i) => {
        const f = (estado.filas[desde + i] ??= { ...filaNueva(), abierta: false });
        if (f.servidor) return;
        fila.forEach((valor, j) => {
          const campo = columnas[j];
          if (campo === 'marca') f.marcaId = valor ? (buscar(D.marcas, valor)?.id ?? null) : null;
          else if (campo === 'categoria') {
            f.categoriaId = valor ? (buscar(D.categorias, valor)?.id ?? null) : null;
            if (valor && !f.categoriaId) sinCategoria.push(valor);
          } else if (campo) f[campo] = valor;
        });
      });
    }, true);
    await dibujarTodo();
    decir(sinCategoria.length ? `Se pegaron ${celdas.length} filas. Estas categorías no existen, elegilas a mano: ${[...new Set(sinCategoria)].join(', ')}.` : `Se ${celdas.length === 1 ? 'pegó 1 fila' : `pegaron ${celdas.length} filas`}.`, sinCategoria.length > 0);
  } catch (err) {
    decir(err instanceof Error ? err.message : 'No se pudo pegar.', true);
  }
}
contenedor.addEventListener('paste', (e) => {
  const c = e.target as HTMLInputElement;
  const columna = COLUMNAS.indexOf(c.dataset?.c as 'nombre');
  const texto = e.clipboardData?.getData('text/plain') ?? '';
  const origen = filaDe(c);
  if (columna < 0 || !origen || !/[\t\n]/.test(texto.trim())) return;
  e.preventDefault();
  void pegar(texto, origen, columna);
});
const ventanaPegar = q<HTMLDialogElement>('[data-pegar]');
const textoPegar = q<HTMLTextAreaElement>('textarea', ventanaPegar);
q('[data-planilla]').addEventListener('click', () => {
  textoPegar.value = '';
  ventanaPegar.returnValue = '';
  ventanaPegar.showModal();
  textoPegar.focus();
});
ventanaPegar.addEventListener('close', () => ventanaPegar.returnValue === 'pegar' && textoPegar.value.trim() && void pegar(textoPegar.value));

// Una prenda por cada foto elegida: después se completa el resto.
q<HTMLInputElement>('[data-fila-por-foto]').addEventListener('change', async (e) => {
  const entrada = e.target as HTMLInputElement;
  const archivos = [...(entrada.files ?? [])];
  entrada.value = '';
  if (!archivos.length) return;
  const nuevas = archivos.map(() => ({ ...filaNueva(), abierta: false }));
  cambio(() => (estado.filas = [...estado.filas.filter(contenido), ...nuevas]), true);
  await dibujarTodo();
  for (const [i, f] of nuevas.entries()) await agregarFotos(f, 'portada', [archivos[i]]);
});

// Se guarda al salir de una celda y al cerrar la pestaña.
contenedor.addEventListener('focusout', programarGuardado);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void guardarYa());

function agregarFila() {
  const f = filaNueva();
  cambio(() => {
    for (const x of estado.filas) x.abierta = false;
    estado.filas.push(f);
  }, true);
  void dibujarTodo().then(() => contenedor.querySelector(`[data-fila="${f.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}
q('[data-agregar]').addEventListener('click', agregarFila);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !(e.target as HTMLElement).matches('input, textarea')) {
    e.preventDefault();
    q<HTMLButtonElement>('[data-deshacer]').click();
  }
});
q('[data-deshacer]').addEventListener('click', async () => {
  const antes = historial.pop();
  if (!antes) return;
  estado.filas = JSON.parse(antes);
  if (!estado.filas.length) estado.filas.push(filaNueva());
  q<HTMLButtonElement>('[data-deshacer]').disabled = historial.length === 0;
  await dibujarTodo();
  programarGuardado();
});
q('[data-solo-incompletos]').addEventListener('click', (e) => {
  soloIncompletos = !soloIncompletos;
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(soloIncompletos));
  revisar ||= soloIncompletos;
  void dibujarTodo();
});
q<HTMLInputElement>('[data-publicar-ya]').addEventListener('change', (e) => {
  estado.publicarYa = (e.target as HTMLInputElement).checked;
  void dibujarTodo();
  programarGuardado();
});

// ───────────── Publicar ─────────────
async function pedir(ruta: string, metodo: string, cuerpo?: unknown) {
  const r = await fetch(ruta, { method: metodo, headers: cuerpo ? { 'content-type': 'application/json' } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = (await r.json().catch(() => null)) as any;
  if (!r.ok) throw new Error(j?.error ?? 'No se pudo completar.');
  return j;
}

// Las fotos que van al producto: las principales y las de los colores que tiene.
const fotosAsubir = (f: Fila): { foto: Foto; colorId: number | null }[] => [
  ...f.fotos.map((foto) => ({ foto, colorId: null })),
  ...Object.entries(f.fotosColor).flatMap(([c, fs]) => (coloresDe(f).includes(Number(c)) ? fs.map((foto) => ({ foto, colorId: Number(c) })) : [])),
];

async function subirFotos(f: Fila) {
  for (const { foto, colorId } of fotosAsubir(f).filter((x) => !x.foto.subida)) {
    const blobs = await fotoGuardada(foto.id);
    if (!blobs) throw new Error(`Se perdió una foto de «${f.nombre}»: agregala de nuevo.`);
    const datos = new FormData();
    for (const t of ['chico', 'mediano', 'grande'] as const) datos.set(t, blobs[t], `${t}.webp`);
    if (blobs.original) {
      datos.set('original', blobs.original, 'original.webp');
      datos.set('encuadre', JSON.stringify(blobs.encuadre ?? { x: 0, y: 0, ancho: 1, alto: 1 }));
    }
    if (colorId) datos.set('colorId', String(colorId));
    decir(`Subiendo fotos de «${f.nombre}»…`);
    const r = await fetch(`/api/admin/productos/${f.servidor!.id}/imagenes`, { method: 'POST', body: datos });
    if (!r.ok) throw new Error(((await r.json().catch(() => null)) as any)?.error ?? `No se pudo subir una foto de «${f.nombre}».`);
    foto.subida = true;
    await guardarYa();
  }
}

q('[data-publicar]').addEventListener('click', async () => {
  if (ocupado) return;
  const lista = q('[data-problemas]');
  lista.hidden = true;
  lista.replaceChildren();
  const filas = estado.filas.filter(contenido);
  if (!filas.length) return decir('Todavía no cargaste ningún producto.', true);
  revisar = true;
  const malas = filas.filter((f) => problemas(f).some((p) => p.grave));
  if (malas.length) {
    for (const f of estado.filas) f.abierta = f === malas[0];
    masAbierto ||= problemas(malas[0]).some((p) => p.campo === 'peso');
    await dibujarTodo();
    contenedor.querySelector(`[data-fila="${malas[0].id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return decir(`Faltan datos en ${malas.length} ${malas.length === 1 ? 'prenda' : 'prendas'}: revisá lo marcado en rojo.`, true);
  }

  ocupado = true;
  actualizarBotones();
  const fallas: string[] = [];
  try {
    // 1) Los productos que todavía no existen se crean juntos (todo o nada).
    const nuevos = filas.filter((f) => !f.servidor);
    if (nuevos.length) {
      decir(`Creando ${nuevos.length} ${nuevos.length === 1 ? 'producto' : 'productos'}…`);
      const r = await pedir('/api/admin/productos/lote', 'POST', {
        productos: nuevos.map((f) => ({
          nombre: f.nombre.trim(),
          categoriaId: f.categoriaId,
          marcaId: f.marcaId,
          materialIds: f.materialIds,
          coleccionIds: f.coleccionIds,
          precioCentavos: aCentavos(f.precio),
          precioCostoCentavos: aCentavos(f.costo),
          enTienda: estado.publicarYa,
          pesoGramos: f.peso.trim() ? Number(f.peso) : null,
          variantes: f.variantes.map((v) => ({ talleId: v.talleId, colorId: v.colorId, stock: stockDe(v) })),
        })),
      });
      nuevos.forEach((f, i) => (f.servidor = r.productos[i]));
      await guardarYa();
      await dibujarTodo();
    }
    // 2) Las fotos, de a una (cada una ya está achicada en el navegador).
    for (const f of filas) {
      try {
        await subirFotos(f);
      } catch (e) {
        fallas.push(e instanceof Error ? e.message : `Falló una foto de «${f.nombre}».`);
      }
    }
    // 3) Si van a la tienda, se publican las que tienen foto y stock. Las demás quedan creadas, sin verse todavía.
    if (estado.publicarYa) {
      for (const f of filas.filter((x) => x.fotos.length && stockTotal(x) && fotosAsubir(x).every((y) => y.foto.subida))) {
        try {
          decir(`Publicando «${f.nombre}»…`);
          await pedir(`/api/admin/productos/${f.servidor!.id}`, 'PATCH', { estado: 'publicado' });
        } catch (e) {
          fallas.push(`«${f.nombre}» se creó, pero no se ve en la tienda: ${e instanceof Error ? e.message : 'no se pudo publicar.'}`);
        }
      }
    }
  } catch (e) {
    decir(e instanceof Error ? e.message : 'No se pudo crear la carga. No se creó nada.', true);
    ocupado = false;
    actualizarBotones();
    return;
  }

  if (fallas.length) {
    lista.hidden = false;
    lista.replaceChildren(...fallas.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    decir('Los productos se crearon, pero hubo problemas. Tocá «Crear» para reintentar lo que falta.', true);
    ocupado = false;
    actualizarBotones();
    return;
  }
  // Ya está todo creado: que el autoguardado al salir no vuelva a dejar la carga pendiente.
  bloqueado = true;
  await idb('estado', 'readwrite', (s) => s.delete('borrador'));
  location.assign('/admin/productos?ok');
});

// ───────────── Arranque ─────────────
async function arrancar() {
  bd = await abrir();
  const guardado = await idb<string>('estado', 'readonly', (s) => s.get('borrador'));
  let previo: Estado | null = null;
  try {
    previo = guardado ? (JSON.parse(guardado) as Estado) : null;
  } catch {}
  // Un borrador del formato anterior de esta pantalla no se puede retomar.
  if (previo && previo.v !== 2) previo = null;
  if (previo?.filas.some(contenido)) {
    const aviso = q('[data-retomar]');
    const n = previo.filas.filter(contenido).length;
    q('[data-retomar-texto]', aviso).textContent = `Tenés una carga sin terminar: ${n} ${n === 1 ? 'prenda' : 'prendas'}, guardada el ${new Date(previo.guardado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}.`;
    aviso.hidden = false;
    bloqueado = true;
    contenedor.inert = true;
    contenedor.classList.add('opacity-50');
    const resolver = () => ((bloqueado = false), (contenedor.inert = false), contenedor.classList.remove('opacity-50'), (aviso.hidden = true));
    q('[data-continuar]').addEventListener('click', async () => {
      estado = previo!;
      for (const f of estado.filas) {
        f.coleccionIds ??= [];
        f.costo ??= '';
      }
      resolver();
      await dibujarTodo();
    });
    q('[data-descartar]').addEventListener('click', async () => {
      if (!await confirmar('¿Descartar la carga sin terminar? No se puede recuperar.')) return;
      resolver();
      await idb('estado', 'readwrite', (s) => s.clear());
      await idb('fotos', 'readwrite', (s) => s.clear());
      estado = { v: 2, filas: [filaNueva()], publicarYa: true, guardado: '' };
      await dibujarTodo();
    });
  }
  estado.filas = [filaNueva()];
  await dibujarTodo();
  if (!bd) q('[data-guardado]').textContent = 'Este navegador no puede guardar el borrador';
}
void arrancar();

addEventListener('beforeunload', (e) => {
  if (ocupado) e.preventDefault();
});
