// Campos de plata del panel ([data-monto]): muestran «$ 40.000» mientras se escribe. El servidor lo lee con `centavos()`.
import { escribirMonto } from '../lib/cobro';

for (const i of document.querySelectorAll<HTMLInputElement>('input[data-monto]')) {
  i.addEventListener('input', () => {
    const monto = escribirMonto(i.value);
    i.value = monto && `$ ${monto}`;
  });
}
