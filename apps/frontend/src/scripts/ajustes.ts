// Ajustes: buscador de tarjetas, cuotas y copia de seguridad.
const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const buscador = document.querySelector<HTMLInputElement>('[data-buscar-ajuste]');
buscador?.addEventListener('input', () => {
  const palabras = simple(buscador.value).split(/\s+/).filter(Boolean);
  let hay = false;
  for (const grupo of document.querySelectorAll<HTMLElement>('[data-grupo]')) {
    let quedan = 0;
    for (const a of grupo.querySelectorAll<HTMLElement>('[data-ajuste]')) {
      a.hidden = !palabras.every((p) => simple(a.dataset.ajuste!).includes(p));
      a.classList.toggle('hidden', a.hidden);
      if (!a.hidden) quedan++;
    }
    grupo.classList.toggle('hidden', !quedan);
    hay ||= quedan > 0;
  }
  document.querySelector<HTMLElement>('[data-sin-resultados]')!.hidden = hay;
});

if (document.querySelector('form[data-pendiente]')) void import('./barra-guardado');

// La cantidad de cuotas solo se puede tocar con las cuotas sin interés activadas.
const activar = document.querySelector<HTMLInputElement>('input[name=cuotas_sin_interes]');
const cantidad = document.querySelector<HTMLInputElement>('input[name=cuotas_cantidad]');
activar?.addEventListener('change', () => cantidad && (cantidad.disabled = !activar.checked));

// La copia se pide tabla por tabla y de a partes, y el archivo se arma acá.
const boton = document.querySelector<HTMLButtonElement>('[data-copia]');
boton?.addEventListener('click', async () => {
  const estado = document.querySelector<HTMLElement>('[data-copia-estado]')!;
  const pedir = async (ruta: string) => {
    const r = await fetch(`/api/admin/copia${ruta}`);
    if (!r.ok) throw new Error();
    return r.json() as Promise<any>;
  };
  boton.disabled = true;
  try {
    const tablas: string[] = await pedir('');
    const datos: Record<string, unknown[]> = {};
    for (const [i, tabla] of tablas.entries()) {
      estado.textContent = `Bajando… ${Math.round((i / tablas.length) * 100)}%`;
      datos[tabla] = [];
      for (let desde: number | null = 0; desde !== null; ) {
        const parte: { filas: unknown[]; sigue: number | null } = await pedir(`/${tabla}?desde=${desde}`);
        datos[tabla].push(...parte.filas);
        desde = parte.sigue;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ fecha: new Date().toISOString(), datos })], { type: 'application/json' }));
    a.download = `sukha-copia-${new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)}.json`;
    a.click();
    estado.textContent = 'Listo. La copia quedó en Descargas.';
  } catch {
    estado.textContent = 'No se pudo bajar la copia. Probá de nuevo.';
  } finally {
    boton.disabled = false;
  }
});
