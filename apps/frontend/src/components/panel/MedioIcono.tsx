import { Banknote, CreditCard, Landmark, QrCode } from 'lucide-preact';

// Ícono de un medio de pago del local, por su nombre.
export default function MedioIcono({ nombre, class: clase }: { nombre: string; class?: string }) {
  const Icono = nombre.startsWith('Efectivo') ? Banknote : nombre.startsWith('Transferencia') ? Landmark : nombre.startsWith('QR') ? QrCode : CreditCard;
  return <Icono class={clase} aria-hidden="true" />;
}
