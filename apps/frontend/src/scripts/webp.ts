// Achica una foto y la convierte a WebP en el navegador, antes de subirla (así se guardan archivos livianos sin pagar ningún servicio).
const CALIDAD = 0.82;

export async function aWebp(archivo: File, anchoMaximo: number): Promise<Blob> {
  const imagen = await createImageBitmap(archivo);
  const escala = Math.min(1, anchoMaximo / imagen.width);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext('2d')!.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, 'image/webp', CALIDAD));
  if (blob?.type === 'image/webp') return blob;
  // Safari no sabe generar WebP desde un canvas (devuelve PNG): se codifica con un módulo WebAssembly, que se baja solo si hace falta.
  const { default: codificar } = await import('@jsquash/webp/encode');
  const datos = lienzo.getContext('2d')!.getImageData(0, 0, lienzo.width, lienzo.height);
  return new Blob([await codificar(datos, { quality: CALIDAD * 100 })], { type: 'image/webp' });
}

