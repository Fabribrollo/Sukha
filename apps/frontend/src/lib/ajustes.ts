// Lo que falta cargar para publicar: una pregunta por dato, en el orden en que se piden (pages/admin/faltan.astro).
// También arma el número de «Faltan N» de Más, Ajustes y Textos.
import { AtSign, Clock, CreditCard, House, IdCard, Image, Mail, Phone, QrCode, Scale, Store, UserRound } from '@lucide/astro';

export type Dato = { clave: string; nombre: string; pregunta: string; ayuda: string; icono: any; ejemplo?: string; teclado?: 'numeric' | 'email' | 'tel' };
const LEGALES = 'Aparece en los textos legales y al pie de la tienda.';
export const DATOS: Dato[] = [
  { clave: 'cuit', nombre: 'CUIT', pregunta: '¿Cuál es tu CUIT?', ayuda: LEGALES, icono: IdCard, ejemplo: '00-00000000-0', teclado: 'numeric' },
  { clave: 'razon_social', nombre: 'Razón social', pregunta: '¿A nombre de quién está el negocio?', ayuda: 'Tu nombre y apellido o la razón social, como figura en ARCA.', icono: Store },
  { clave: 'condicion_fiscal', nombre: 'Condición fiscal', pregunta: '¿Cuál es tu condición fiscal?', ayuda: LEGALES, icono: Scale, ejemplo: 'Monotributista' },
  { clave: 'domicilio_comercial', nombre: 'Domicilio', pregunta: '¿Cuál es el domicilio del negocio?', ayuda: LEGALES, icono: House, ejemplo: 'Alberdi 129, Neuquén' },
  { clave: 'horario_atencion', nombre: 'Horario de atención', pregunta: '¿En qué horario respondés consultas?', ayuda: 'Por WhatsApp y email. Se lee después de «Atendemos…», así que empezalo en minúscula.', icono: Clock, ejemplo: 'de lunes a viernes de 9 a 17' },
  { clave: 'responsable_atencion', nombre: 'Quién responde los reclamos', pregunta: '¿Quién responde los reclamos?', ayuda: 'Aparece en los textos legales.', icono: UserRound, ejemplo: 'la administración de Sukhä' },
  { clave: 'whatsapp', nombre: 'WhatsApp', pregunta: '¿Cuál es el WhatsApp de la tienda?', ayuda: 'Con código de país.', icono: Phone, ejemplo: '+5492990000000', teclado: 'tel' },
  { clave: 'instagram', nombre: 'Instagram', pregunta: '¿Cuál es el Instagram de la tienda?', ayuda: 'Solo el usuario, sin @.', icono: AtSign },
  { clave: 'email_contacto', nombre: 'Email de contacto', pregunta: '¿A qué email te escriben las clientas?', ayuda: 'Se ve en la tienda.', icono: Mail, teclado: 'email' },
  { clave: 'alias_transferencia', nombre: 'Alias', pregunta: '¿A qué alias te transfieren?', ayuda: 'Se lo mostramos a quien paga por transferencia.', icono: CreditCard },
  { clave: 'titular_transferencia', nombre: 'Titular de la cuenta', pregunta: '¿Quién es el titular de esa cuenta?', ayuda: 'Se lo mostramos a quien paga por transferencia.', icono: UserRound },
  { clave: 'data_fiscal_url', nombre: 'QR de Data Fiscal', pregunta: '¿Cuál es el código de tu Data Fiscal?', ayuda: 'En ARCA, formulario 960 (Data Fiscal), copiá el código que te da y pegalo entero acá.', icono: QrCode },
  { clave: 'logo_clave', nombre: 'Logo', pregunta: '¿Tenés el logo?', ayuda: 'Con fondo transparente y al menos 400 px de ancho. Sin logo, la tienda muestra el nombre escrito.', icono: Image },
];
export const faltantes = (config: Record<string, unknown>) => DATOS.filter((d) => !String(config[d.clave] ?? '').trim());
export const cuantosFaltan = (n: number) => (n === 1 ? 'Falta 1 dato' : `Faltan ${n} datos`);

// Del código que da ARCA para Data Fiscal (un <a href="…"><img …></a>) alcanza con el link.
export const linkDataFiscal = (crudo: string) => crudo.match(/href\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? crudo;
// Los errores del backend empiezan con el nombre interno del campo.
export const sinClave = (error: string) => error.replace(/^[a-z_A-Z]+: /, '');
