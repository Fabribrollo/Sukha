# Diseño del panel: traspaso para programarlo

2026-12-25. Fabrizio pidió pasar el diseño al hilo «Unificar el POS con la tienda». Ese hilo programa todas las pantallas; el hilo «Diseñar las pantallas del POS y panel» contesta las dudas de diseño y, si no las sabe, le pregunta a Fabrizio.

## Dónde está

- **Lienzo (la verdad):** https://claude.ai/artifact/4189oSDRrGa3brWz8QYwAZ. Fabrizio puede seguir comentando ahí; ante una diferencia, vale el lienzo.
- **HTML de cada pantalla:** `.cache/diseno-panel/html/` (medidas, colores, textos e íconos exactos; las interactivas traen su lógica al final). Carpeta ignorada por git.
- **Capturas:** `.cache/diseno-panel/capturas/`. Computadora 1440 × 900, celular 390 × 844.

Los datos de las pantallas son de ejemplo. Todo sale de la base real; si un dato no existe, no inventarlo.

## Pantallas y página actual

| Lienzo | Qué es | Hoy en `apps/frontend/src/pages/admin/` |
|---|---|---|
| Inicio | Inicio | `index` |
| Cobrar, CobrarBuscar, Cobro, CobroListo | Cobrar: vacío, buscando, pago, cobrado | nueva |
| VentasLocal | Ventas del local | nueva |
| CajaAbrir, Caja, Cierre, Cierres | Caja | nueva |
| VentasWeb | Ventas online | `pedidos/index`, `pedidos/[id]` |
| VentaNueva | Nueva venta online | `pedidos/nuevo` |
| CambiosWeb | Cambios, dentro de Ventas online | `solicitudes` |
| Carritos | Carritos abandonados | `carritos` |
| Descuentos | Descuentos | `cupones`, `promociones` |
| Envios | Envíos | `envios` |
| Pagina, MenuTienda, Textos, Links | Diseño de la tienda, en pestañas | `portada` (y `banners`), `cabecera`, `textos`, `links` |
| Emails | Emails | `emails` |
| ProductosPc, ProductoPc | Productos y edición | `productos/index`, `productos/[id]` |
| CargaRapida | Carga rápida | `productos/carga-rapida` |
| EtiquetasProducto, Etiquetas | Etiquetas de una prenda y generales | `productos/[id]/etiquetas`; la general es nueva |
| Stock, Ingreso, Movimientos | Stock, Llegó mercadería, Movimientos | nuevas |
| Categorias, Colecciones, Talles | Pestañas de Productos | `categorias`, `colecciones`, `opciones` |
| Clientas, Reportes | | `clientas`, `reportes` |
| Ajustes, Cuentas, Redirecciones | Ajustes, Vendedoras, Redirecciones | `configuracion`; Vendedoras es nueva; `redirecciones` |
| Ingresar | Ingreso | `login` |
| Main, Ventas, Venta, Productos, Producto, Faltan, Mas | Celular | las mismas páginas |

Lo que hoy funciona y no aparece dibujado (SEO por producto en `buscadores`, remito, banners con fechas, plantillas, deshacer/rehacer, borrador y publicar) **no se borra**: se conserva y se consulta dónde va. En celular solo están dibujadas siete pantallas; las demás siguen el mismo estilo en una columna.

## Menú

Fijo, oscuro, 256 px, siempre igual. Arriba `SUKHÄ` e Inicio; después tres grupos:

- **Punto de venta:** Cobrar, Ventas del local, Caja.
- **Tienda online:** Ventas online, Carritos abandonados, Descuentos, Envíos, Diseño de la tienda, Emails.
- **Compartido:** Productos, Clientas, Reportes, Ajustes.

Abajo, el nombre de quien está usando el sistema y el botón de cerrar sesión. No hay pantalla «Mi cuenta» ni «Olvidé mi contraseña».

## Estilo

- Fondo blanco. Tinta `#1e1c19`, texto secundario `#625d55`, papel `#f5f4f1`, terracota `#9c3d22` solo para la acción principal, `#ead9d1` de apoyo. Rojo y amarillo solo para avisos (agotado, queda una). Verde `#0c7a43` en interruptores prendidos.
- Letra Figtree; Fraunces solo dentro de las vistas previas de la tienda. Íconos Lucide. Fotos reales de las prendas.
- Campos para escribir: blancos, borde `1.5px #8f897e`. Botones: grises sin borde. Todo lo que se toca tiene que parecer un botón.
- Filas de listas: línea recta `#cfc9bd` en todas, incluida la última y la seleccionada. La fila entera se toca.
- Panel derecho: hoja blanca de todo el alto, puntas izquierdas redondeadas (28 px) y sombra angosta.
- Sin librerías nuevas: Tailwind, Lucide y los componentes de `components/panel`.

## Reglas de Fabrizio

- Nada de texto innecesario; lo que se usa poco se abre al pedirlo (descripción y cuidados, vista de Google).
- Un punto dominante por pantalla, sin cajas dentro de cajas ni modales anidados, sin saltos al cargar.
- Fechas dd/mm/aaaa. Períodos «Hoy | Ayer | 7d | 1m | 1a | Todo» más selector de fecha.
- No colorear solo el número en los filtros.
- Lo que se corrige en una pantalla se corrige en todas donde pase lo mismo.
- Replicar el lienzo exacto y comparar lado a lado.

## Cómo funciona cada cosa ya decidida

- **Cobrar:** arranca vacío. Las prendas aparecen al escanear, buscar (nombre, marca, código) o filtrar (marca, categoría, talle, color). Descuento por prenda y a toda la venta, solo en porcentaje; primero el de la prenda. Sin botón de libreta ni factura.
- **Ventas del local:** fecha y hora en cada venta, reimprimir y anular. Sin botón Cobrar.
- **Caja:** la vendedora puede abrirla y cerrarla, sin ver ganancias ni costos.
- **Productos:** todos se venden en el local; el único interruptor es si también van en la tienda online. En la lista, solo el número de stock; en Editar producto, «12u».
- **Editar producto:** nombre arriba a todo el ancho. «Variantes» es una tabla color × talle con un botón «Talles y colores»; si se saca un talle y se vuelve a poner, recupera su stock mientras no se guarde. «Ver en la tienda», solo ícono.
- **Carga rápida:** la fila solo se lee; al tocarla se despliega (una por vez) y ahí se edita todo. Quedan «Crear una fila por foto», que sube varias fotos y arma una fila con cada una, y «Pegar desde una planilla».
- **Etiquetas:** en la prenda, «Todo el stock» o «Elegir cuáles»; en la general, «Lo último que llegó» o «Elegir prendas» (aparecen al buscar). Un botón abajo a todo el ancho: «Imprimir todo el stock» o «Imprimir N etiquetas». Tiene que permitir una de una variante, varias de una variante, varias variantes juntas y todo el stock. Tamaño e impresora, en Ajustes.
- **Vendedoras:** nombre, email, contraseña nueva, puede entrar, borrar con confirmación. Una vendedora con ventas no debería perder su historial al borrarla: conservar su nombre en las ventas.

## Solo dibujado, a resolver al programar

Cambiar foto en Carga rápida, imprimir y los filtros de las pantallas que no son interactivas. Faltan los estados de carga, error y lista vacía que no estén dibujados: usar los componentes que ya existen.

## Sin definir

- Qué partes del menú ve la vendedora además de Punto de venta. Se le preguntó a Fabrizio.

## Orden sugerido

1. Menú y componentes comunes. 2. Cobrar, Ventas del local y Caja. 3. Productos, Carga rápida, Stock y Etiquetas. 4. Ventas online y el resto.
