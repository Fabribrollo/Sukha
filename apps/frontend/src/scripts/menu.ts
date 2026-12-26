// <details data-menu>: se cierra al tocar afuera o con Escape, y solo hay uno abierto.
const abiertos = () => document.querySelectorAll<HTMLDetailsElement>('details[data-menu][open]');
document.addEventListener('click', (e) => abiertos().forEach((d) => { if (!d.contains(e.target as Node)) d.open = false; }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') abiertos().forEach((d) => { d.open = false; d.querySelector('summary')?.focus(); }); });
