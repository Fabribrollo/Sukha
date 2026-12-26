// Ficha de producto: la tabla de variantes, el precio con su ganancia y los botones que piden confirmar.
import { montar } from '../components/panel/montar';
import Variantes from '../components/panel/Variantes';
import { leerMonto } from '../lib/cobro';
import { pesos } from '../lib/formato';
import { confirmar } from './dialogo-panel';
import './montos';

montar(Variantes);

// En el celular las fotos se ven chicas; para ordenarlas, borrarlas o ponerles color se agrandan desde el menú.
document.querySelector('[data-editar-fotos]')?.addEventListener('click', (e) => {
	document.querySelector('[data-seccion-fotos]')!.toggleAttribute('data-grandes');
	(e.currentTarget as HTMLElement).closest('details')!.open = false;
	scrollTo({ top: 0 });
});

const precios = document.querySelector<HTMLElement>('[data-precios]')!;
const valor = (nombre: string) => leerMonto(precios.querySelector<HTMLInputElement>(`[name=${nombre}]`)!.value);
const ganas = precios.querySelector<HTMLElement>('[data-ganas]')!;
const calcular = () => {
	const [precio, oferta, costo] = [valor('precio'), valor('oferta'), valor('costo')];
	ganas.hidden = !precio || costo === null;
	if (ganas.hidden) return;
	const n = (oferta ?? precio!) - costo!;
	ganas.lastElementChild!.textContent = pesos(n);
	ganas.classList.toggle('text-error-600', n < 0);
};
precios.addEventListener('input', calcular);
calcular();
const [agregar, campo] = [precios.querySelector<HTMLElement>('[data-oferta]')!, precios.querySelector<HTMLElement>('[data-oferta-campo]')!];
const oferta = campo.querySelector('input')!;
const verOferta = (si: boolean) => { agregar.hidden = si; campo.hidden = !si; if (si) oferta.focus(); else { oferta.value = ''; calcular(); } };
agregar.addEventListener('click', () => verOferta(true));
campo.querySelector('[data-sin-oferta]')!.addEventListener('click', () => verOferta(false));

for (const f of document.querySelectorAll<HTMLFormElement>('form[data-confirmar]'))
	f.addEventListener('submit', async (e) => {
		if (e.defaultPrevented || f.dataset.ok) return;
		e.preventDefault();
		if (await confirmar(f.dataset.confirmar!)) { f.dataset.ok = '1'; f.requestSubmit(); }
	});
