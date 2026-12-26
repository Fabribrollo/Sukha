// «Agregar sección» y «Agregar al menú»: una ventana con los tipos ([data-tipos]); al tocar uno se avisa cuál y se cierra.
export function alElegirTipo(agregar: (tipo: string) => void) {
  const ventana = document.querySelector<HTMLDialogElement>('[data-tipos]')!;
  document.querySelector('[data-abrir-tipos]')!.addEventListener('click', () => ventana.showModal());
  ventana.addEventListener('click', (e) => {
    const tipo = (e.target as Element).closest<HTMLElement>('[data-tipo]')?.dataset.tipo;
    if (tipo || e.target === ventana || (e.target as Element).closest('[data-cerrar-tipos]')) ventana.close();
    if (tipo) agregar(tipo);
  });
}
