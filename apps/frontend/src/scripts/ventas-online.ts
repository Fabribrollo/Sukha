// Ventas online: confirmar antes de dar por pagada, copiar, tildar lo que ya se juntó y elegir por cuál se cambia.
import { confirmar } from './dialogo-panel';

for (const f of document.querySelectorAll<HTMLFormElement>('form[data-confirmar]'))
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await confirmar(f.dataset.confirmar!)) f.submit();
  });

for (const boton of document.querySelectorAll<HTMLButtonElement>('[data-copiar]')) {
  const texto = boton.querySelector('span')!;
  const antes = texto.textContent;
  boton.addEventListener('click', async () => {
    await navigator.clipboard.writeText(boton.dataset.copiar!);
    texto.textContent = 'Copiado';
    setTimeout(() => (texto.textContent = antes), 1500);
  });
}

// Lo que ya se juntó se recuerda en este navegador, solo de las últimas ventas.
const lista = document.querySelector<HTMLElement>('[data-juntar]');
if (lista) {
  const CLAVE = 'sukha-juntadas';
  const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as [string, string[]][]; } catch { return []; } };
  const id = lista.dataset.juntar!;
  const casillas = [...lista.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const juntadas = leer().find(([v]) => v === id)?.[1] ?? [];
  for (const c of casillas) c.checked = juntadas.includes(c.value);
  lista.addEventListener('change', () => localStorage.setItem(CLAVE, JSON.stringify([[id, casillas.filter((c) => c.checked).map((c) => c.value)], ...leer().filter(([v]) => v !== id)].slice(0, 50))));
}

for (const s of document.querySelectorAll<HTMLSelectElement>('[data-quiere]')) {
  const hay = s.closest('.rounded-\\[22px\\]')!.querySelector<HTMLElement>('[data-hay]')!;
  const ver = () => {
    const o = s.selectedOptions[0];
    hay.hidden = !o?.value;
    hay.textContent = `Hay ${o?.dataset.stock} en ${o?.textContent}`;
  };
  s.addEventListener('change', ver);
  ver();
}
