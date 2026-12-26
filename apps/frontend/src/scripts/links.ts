// Editor de los links de la tienda: orden por arrastre, interruptor de visibilidad (se guardan solos) y el ejemplo de dirección según el ícono.
import { ordenable } from './ordenable';

const lista = document.querySelector<HTMLElement>('[data-orden]');
const estado = lista?.parentElement?.querySelector<HTMLElement>('[data-estado]');
const decir = (texto: string, error = false) => {
  if (!estado) return;
  estado.textContent = texto;
  estado.classList.toggle('text-error-600', error);
  estado.classList.toggle('text-gray-500', !error);
};
const refrescar = () => document.querySelector<HTMLIFrameElement>('[data-vista]')?.contentWindow?.location.reload();

if (lista) {
  ordenable(lista, {
    asa: '[data-asa]',
    guardar: async (ids) => {
      decir('Guardando…');
      const r = await fetch(lista.dataset.orden!, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
      r?.ok ? (decir(''), refrescar()) : decir('No se pudo guardar el orden. Recargá la página.', true);
    },
  });
  for (const casilla of lista.querySelectorAll<HTMLInputElement>('input[data-visible]')) {
    casilla.addEventListener('change', async () => {
      const activo = casilla.checked;
      const r = await fetch(`/api/admin/links/${casilla.dataset.visible}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ activo }) }).catch(() => null);
      if (r?.ok) {
        const detalle = casilla.closest('li')!.querySelector<HTMLElement>('[data-detalle]')!;
        detalle.textContent = activo ? detalle.dataset.detalle! : 'Oculto';
        decir('');
        refrescar();
      } else {
        casilla.checked = !activo;
        decir('No se pudo guardar. Probá de nuevo.', true);
      }
    });
  }
}

// El campo «Dirección» muestra un ejemplo distinto según el ícono elegido.
for (const ventana of document.querySelectorAll<HTMLDialogElement>('dialog')) {
  const icono = ventana.querySelector<HTMLSelectElement>('select[name=icono]');
  const url = ventana.querySelector<HTMLInputElement>('input[name=url]');
  const poner = () => url && icono && (url.placeholder = icono.selectedOptions[0]?.dataset.ejemplo ?? 'https://…');
  icono?.addEventListener('change', poner);
  poner();
}
