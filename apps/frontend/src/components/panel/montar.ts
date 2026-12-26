import { type ComponentType, h, render } from 'preact';

// Monta la pantalla en su [data-isla] con los datos de data-datos. No es una isla de Astro porque la política de seguridad del
// panel no deja correr los scripts en línea que ellas necesitan.
export function montar(Pantalla: ComponentType<any>) {
  const donde = document.querySelector<HTMLElement>('[data-isla]')!;
  donde.replaceChildren(); // lo que haya puesto el servidor mientras cargaba
  render(h(Pantalla, JSON.parse(donde.dataset.datos!)), donde);
}
