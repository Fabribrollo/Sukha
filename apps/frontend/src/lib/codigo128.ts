// Código de barras Code 128 (juego C: dos dígitos por símbolo) para los códigos de 6 dígitos de las prendas.
// Cada símbolo son 6 anchos: barra, espacio, barra, espacio, barra, espacio (norma ISO/IEC 15417).
const PATRONES =
  '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'
    .match(/.{6}/g)!;
const FIN = '2331112';

// Barras del código, en módulos: dónde empieza y cuánto mide cada una. Seis dígitos ocupan siempre 68 módulos.
export function barras128(codigo: string) {
  if (!/^(\d\d)+$/.test(codigo)) throw new Error(`Código no válido para la etiqueta: ${codigo}`);
  const valores = [105, ...codigo.match(/../g)!.map(Number)];
  const control = valores.reduce((s, v, i) => s + v * Math.max(i, 1), 0) % 103;
  const anchos = [...valores, control].map((v) => PATRONES[v]).join('') + FIN;
  const barras: { x: number; ancho: number }[] = [];
  let x = 0;
  [...anchos].forEach((a, i) => {
    if (i % 2 === 0) barras.push({ x, ancho: Number(a) });
    x += Number(a);
  });
  return { barras, ancho: x };
}
