# Plan: unificar el POS con la tienda (borrador, 2026-12-22)

Es un plan, no hay nada implementado. Salió de leer el código de los dos proyectos; lo que no se pudo saber del código está como pregunta al final, con recomendación.

## 1. Cómo están hoy

| | POS (`POS-SUKHA/POS`) | Tienda (`Sukhaind`) |
|---|---|---|
| Tecnología | Electron + Express + Prisma + **SQLite local** (`%APPDATA%\@pos\electron\pos.db`) | Astro + Hono + Drizzle en Workers + **D1** |
| Productos | `Producto` (código interno, código de barras, SKU) + `Variante` (nombre, color, talle, código de barras propio) | `producto` + `variante` (talle, color, SKU obligatorio, **sin código de barras**) |
| Plata | `Decimal` en pesos | enteros en centavos |
| Stock | tabla `Stock` por depósito y variante + `MovimientoStock` | un número por variante + `movimiento_stock` (tipos `carga`, `ajuste`, `venta_local`, `reserva`…) |
| Ventas | `Venta`/`ItemVenta`/`Pago`, `Caja`, cuentas corrientes, devoluciones, compras, proveedores, listas de precio, roles y usuarios | `pedido` (exige nombre, email, teléfono, DNI), pagos MP/transferencia, `canal` (web/manual) |
| Datos reales | **Ninguno**: la base tiene 0 productos, 0 ventas, 1 caja (respaldo en `POS-SUKHA/respaldo-claude/`) | catálogo cargado en staging y producción |

Dos hechos que simplifican: el POS **no tiene datos que migrar**, y el POS ya acepta **efectivo** (así que «sin efectivo» de octubre ya no vale en el POS).

## 2. La decisión grande: dónde vive el cobro del local

| Opción | Qué es | Pros | Contras |
|---|---|---|---|
| **A. Cobro web dentro de `/admin` (recomendada)** | El POS se reescribe como pestaña del panel actual, misma base D1 | Una sola base: stock siempre igual en local y web, sin sincronizar. Funciona en la compu, el celular o la tablet. Costo cero (misma cuenta). Es lo que hacen Shopify POS y Tiendanube POS (un solo inventario) | Hay que rehacer la pantalla de cobro (se reutiliza el diseño y la lógica del POS actual). Sin internet no se cobra, salvo que se agregue modo sin conexión (ver pregunta 1) |
| B. Dejar el POS Electron y sincronizarlo con la tienda | Dos bases, una API que las iguala | Sigue andando sin internet | Dos stocks que se pisan (se vende lo mismo en local y web), conflictos, mucho código frágil. Es la peor opción para una tienda chica |
| C. Electron como «cáscara» del panel web | Igual que A, pero en app de escritorio | Impresora y lector USB más fáciles | Mantener un instalador. Se puede sumar después sobre A sin rehacer nada |

Recomiendo **A**, y C solo si la Y41BT por Bluetooth da problemas en el navegador.

## 3. Qué se comparte y qué queda aparte

**Productos (compartidos, una sola ficha):** nombre, categoría, marca, variantes (talle/color), precio, stock, **código de barras** (nuevo, por variante), y fotos solo para la web.

**Cambios al esquema (migraciones nuevas, números a confirmar contra staging, que ya tiene la 0017):**
1. `variante.codigo_barras` (texto, único, opcional) + generador de códigos internos tipo EAN-13 para prendas sin código de fábrica.
2. `producto.en_tienda` (0/1, por defecto 1): el botón «Mostrar en la tienda online».
3. `venta_local` + `venta_local_item` + `venta_local_pago` (tablas propias; ver abajo por qué no se usa `pedido`).
4. Caja del día (apertura/cierre/diferencia) si se confirma en la pregunta 5.

**Botón «mostrar en la tienda» (tu idea):** sí. Es lo que hace Shopify con «canales de venta» y Tiendanube con «mostrar en tienda». Recomiendo no mezclarlo con `estado` (borrador/publicado): `estado` dice «está listo», `en_tienda` dice «dónde se vende». Reglas:
- `en_tienda = 0`: no aparece en la web, no pide fotos ni SEO, no cuenta en colecciones ni en el carrito; sigue vendiéndose en el cobro del local.
- Para pasar a `en_tienda = 1` y publicar valen las validaciones de hoy (foto, categoría, etc.).
- La web filtra por `estado = 'publicado' AND en_tienda = 1` en el único lugar donde ya filtra (`catalogo.service.ts`, `cabecera.service.ts`, `alertas`, `carritos`: hoy son 5 sitios; conviene centralizar la condición en una sola expresión).

**Ventas del local: tablas propias, no `pedido`.** `pedido` exige nombre, email, DNI, envío y reserva; una venta de mostrador no tiene nada de eso y forzarlo ensucia los reportes y los emails. Los reportes se unen leyendo ambas (con el campo `canal`: web, manual, local).

**Stock:** un solo número por variante, compartido. La venta del local descuenta con el movimiento `venta_local` que ya existe (pasa de «a mano» a automático al cobrar). Se mantiene la validación de stock disponible en las dos puntas.

**Precio:** por producto, igual que hoy en la tienda. El POS actual tiene listas de precio (minorista, mayorista, online), que se dejan afuera salvo que digas lo contrario (pregunta 4).

## 4. Pestañas en `/admin`

- **Cobro del local**: pantalla de venta (escanear o buscar, carrito, descuentos, medios de pago incluido efectivo, ticket), caja del día, ventas del local, devoluciones.
- **Tienda online**: lo de hoy (pedidos, portada, cabecera, cupones, envíos…).
- **Compartido** (arriba o en un bloque aparte): Productos, Stock, Reportes, Configuración.

Rol: hoy hay un solo admin. El cobro necesita una cuenta de vendedora que **solo** vea la pestaña de cobro (no costos ni configuración). Se resuelve con un rol simple `cajera`, no con el sistema de roles completo del POS (en el CLAUDE.md los roles estaban descartados; esto lo reabre mínimamente: pregunta 6).

## 5. Etiquetas y lector de código de barras

- **Lector**: casi todos funcionan como teclado; el campo de búsqueda del cobro con foco permanente alcanza. Sin librería.
- **Impresión**: página de etiquetas (40×30 y 10×15) con código de barras dibujado en SVG (Code128, ~1 KB de librería o a mano) y `window.print()` con tamaño de página exacto. Con la Future Print Y41BT por USB funciona como impresora de Windows. Bluetooth: Windows la ve igual si está emparejada; **no** hace falta WebBluetooth. Se prueba con tu impresora antes de dar por cerrado.
- Imprimir etiquetas desde la ficha del producto (todas las variantes) y desde «Carga rápida» (las recién cargadas).

## 6. Riesgos de costo cero y rendimiento

- **10 ms de CPU de la web gratis** (error 1102 de noviembre): el cobro son pocas consultas por venta, pero la **búsqueda del catálogo** no debe armar todo cada vez. Plan: el catálogo del cobro se baja una vez al abrir la caja (~190 prendas = pocos KB), se busca en el navegador y solo el cobro escribe al servidor. Así el cobro no suma carga a las páginas de la tienda.
- **D1 gratis**: 100.000 escrituras/día y 5 millones de lecturas; un local chico queda lejos del tope. Cada venta son ~4–6 escrituras.
- **KV** (fotos) no se toca.
- **Sin internet en el local**: el mayor riesgo real de la opción A. Mitigación barata: cola local (guardar la venta en el navegador y subirla al volver la conexión) pero con riesgo de vender stock que ya no está. Primero consultar la pregunta 1.
- **Respaldo**: `npm run db:backup` ya existe; las ventas del local pasan a estar en la misma base, así que quedan cubiertas.

## 7. Fases (cada una se puede entregar sola)

1. **Base común**: `codigo_barras` en variantes, `en_tienda` y su botón, filtro centralizado en la web, generador de códigos. Sin cambios visibles para clientas.
2. **Etiquetas**: impresión desde la ficha y la Carga rápida; prueba con la Y41BT.
3. **Cobro del local (versión mínima)**: escanear/buscar → carrito → pagar (efectivo, débito/crédito, transferencia, MP QR) → descuenta stock → ticket. Pestañas en `/admin`.
4. **Caja y reportes**: apertura/cierre del día, ventas del local en Reportes junto a la web (por canal).
5. **Después, si se pide**: devoluciones y cambios en el local, saldo a favor, listas de precio, cuentas corrientes, compras a proveedores, Electron como cáscara.

Qué **no** se trae del POS al inicio: cuentas corrientes de clientes, compras/proveedores, listas de precio, depósitos múltiples, auditoría completa. Están en el POS pero no hay datos, y cada uno es una pieza grande. Se suman cuando haga falta.

## 8. Qué se hace con el POS actual

Nada se borra. Queda funcionando tal cual (ya prende con `pnpm dev:electron`) hasta que la fase 3 lo reemplace. Como no tiene datos, no hay migración.

## 9. Preguntas (con mi recomendación)

1. **¿El local tiene internet estable?** Recomiendo asumir que sí y no armar modo sin conexión. Si se corta, se anota la venta en papel y se carga después.
2. **¿Un solo stock para local y web?** Recomiendo que sí (lo que se vende en el local baja de la web al instante). La alternativa, reservar unidades solo para el local, complica todo.
3. **¿Efectivo?** El POS ya lo tiene. Recomiendo permitirlo en el local y mantener «sin efectivo» solo para la web (obvio).
4. **¿Precio distinto en el local que en la web?** Recomiendo uno solo por producto (como hoy). Si querés un precio de local o mayorista, es una lista de precios más: se puede sumar luego sin romper nada.
5. **¿Hacés cierre de caja diario con conteo de efectivo?** Recomiendo sí, simple (apertura con monto, cierre con diferencia).
6. **¿Quién cobra?** ¿Solo vos o alguien más? Si hay más personas, sumo el rol `cajera` (solo ve el cobro).
7. **Factura:** ¿hay que emitir factura electrónica en el local? El POS actual no lo hace. Recomiendo dejarlo fuera (ARCA/AFIP es otro proyecto) y que el ticket diga «no válido como factura».
8. **Productos solo del local sin fotos:** ¿esos productos van en las categorías de la tienda o en una «Solo local» interna? Recomiendo la categoría que corresponda, ocultos de la web por `en_tienda = 0`.
9. **Etiquetas:** ¿qué debe llevar (nombre, talle/color, precio, código)? Recomiendo nombre corto + talle/color + precio + código de barras.

## 10. Aclaración sobre vender sin conexión (verificado en `0001_esquema_inicial.sql`)

`variante.stock` tiene `CHECK (stock >= 0)`: el stock **no puede quedar en negativo**. Si el local vende sin internet una unidad que la web ya vendió, la subida de esa venta fallaría. Por eso, al subir la cola: se descuenta hasta 0, la diferencia se guarda como **faltante** (`movimiento_stock` tipo `faltante_local`, con la venta) y el panel avisa «revisar». La venta del local nunca se rechaza. No hace falta tocar el CHECK, que protege a la web de sobreventa.

## 11. Decisión (Fabrizio, 2026-12-22)

Pregunta 1 resuelta: **sin modo sin conexión**. Si se corta internet, se anota en una libreta y se carga después. Se descartan la cola local y el «faltante» de la sección 10 (queda solo como idea futura). Hace falta una forma de **cargar una venta pasada** con su fecha y hora reales.

## 12. Decisión: varias cuentas (Fabrizio, 2026-12-22)

Pregunta 6 resuelta: **hay más de una persona cobrando**. Hoy: el POS tiene usuarios con 3 roles (ADMINISTRADOR, ENCARGADO, VENDEDOR); la tienda tiene la tabla `admin` (email + contraseña, sin rol) y todas las cuentas ven todo. Plan: agregar `admin.rol` (`administrador` | `encargado` | `vendedora`) con migración nueva, y que cada venta guarde quién la hizo. `vendedora` solo ve el cobro; `encargado` suma caja y reportes del local; `administrador` ve todo. Se reutiliza el login actual (cookie `__Host-sesion`, bloqueo por intentos). Sin 2FA ni permisos finos. Las cuentas se crean desde el panel.

## 13. Decisión: solo dos roles (Fabrizio, 2026-12-22)

Corrige la sección 12: **solo `administrador` y `vendedora`**; se descarta `encargada`, también en el POS actual. `vendedora`: solo el cobro del local. `administrador`: todo (tienda online, caja y reportes, costos, configuración). Si la caja o los reportes del local deben verse por la vendedora, es una pregunta abierta (queda en solo administrador por defecto).

## 14. Decisiones (Fabrizio, 2026-12-22)

- **Cierre de caja diario con conteo de efectivo: sí** (ya lo hace hoy). Entra en la fase 4: apertura con monto, cierre con conteo y diferencia.
- **Factura electrónica en el local: no, por ahora.** El ticket dice «no válido como factura».
- Pendientes sin respuesta: stock único (rec. sí), efectivo (rec. sí en local), precio único (rec. sí), productos solo del local (rec. categoría normal + `en_tienda = 0`), etiquetas (rec. nombre + talle/color + precio + código), y si la vendedora abre/cierra su caja (por defecto solo administrador).

## 15. Plan cerrado (Fabrizio, 2026-12-22)

Aceptadas todas las recomendaciones de la sección 9: stock único, efectivo en el local, precio único por producto, productos solo del local con `en_tienda = 0` en su categoría normal, etiquetas con nombre + talle/color + precio + código de barras.

**Pendiente a propósito:** qué ve y qué puede hacer cada rol (en particular si la vendedora abre/cierra caja y ve reportes). Se define más adelante; hasta entonces, el diseño solo prevé los dos roles y que cada venta guarde quién la hizo. No bloquea la fase 1 (base común) ni la 2 (etiquetas).

**Próximo paso:** implementar la fase 1 cuando Fabrizio lo pida.

## 16. Fase 1 hecha en local (2026-12-25), sin commitear ni desplegar

- Migración `0018_base_pos.sql`: `producto.en_tienda`, `producto.precio_costo_centavos`, `admin.rol` (la columna existe, pero todavía **no limita nada**). Próxima libre: 0024 (0019 y 0020 son de la fase 2; 0021 y 0022, de la 3).
- La web exige `estado = 'publicado' AND en_tienda = 1`. Ficha: casilla «Mostrar en la tienda online», costo y código por variante. Insignia «Solo local» en la lista.
- SKU nueva = 6 dígitos (reemplaza a `codigo_barras` de la sección 3).
- Al desplegar: **primero la migración, después el backend y el frontend**.
- Para la fase del cobro: `oculto` también es el estado en que queda un producto con ventas al borrarlo; el cobro no debe ofrecerlo. Un producto solo del local puede quedar en `borrador` (sin fotos) y venderse igual.
- Pendiente para la fase 2: bloquear la edición de la SKU una vez impresa la etiqueta; costo y «solo local» en la Carga rápida.

## 17. Fase 2, etiquetas: hecha en local (2026-12-25), falta probar en papel

- Migración `0019_codigos_de_6_digitos.sql`: todas las variantes pasan al código de 6 dígitos (los pedidos viejos guardan su copia de la SKU). La SKU ya no se edita.
- Pantalla `/admin/productos/:id/etiquetas` (botón «Etiquetas» en la ficha): 40 × 30 mm, una por página, hasta 300 por vez. Código 128-C hecho en `src/lib/codigo128.ts`, sin librería. Muestra el precio de lista, no el de oferta.
- Prueba: `tests/navegador/etiquetas.check.mjs` (tamaño y cantidad de páginas).
- **Falta**: imprimir en la Y41BT y leer con el lector.
- Migración `0020_codigos_sin_reusar.sql`: el código de una variante borrada no se vuelve a usar, porque puede seguir impreso.

## 18. Fase 3, parte interna: hecha en local (2026-12-25). Falta la pantalla

- Migración `0021_ventas_del_local.sql`, `services/local.service.ts`, rutas en `docs/API.md`. Tests: `local.test.ts` y `tests/navegador/local.check.mjs` (API + D1 local).
- Ajustes respecto del §3 del análisis: descuento en % por prenda (migración 0022) y sobre toda la venta, en ese orden, sin cuotas ni recargo, cliente como nombre y teléfono sueltos (sin unir a `clienta`), anular usa el movimiento `devolucion`.
- Una venta de la libreta entra en la caja que esté **abierta al cargarla**, aunque su fecha sea anterior: conviene cargarla antes de cerrar la caja de ese día.
- Lo vendido en el local ya no se puede borrar del catálogo (se oculta, igual que lo vendido en la web).
- **Roles en el backend** (Fabrizio, 2026-12-25: la vendedora abre y cierra caja, sin ver costos ni ganancias): la vendedora entra solo a `/api/admin/local`, `/yo` y `/logout`; una ruta nueva queda cerrada para ella salvo que se ponga arriba de `soloAdministrador`. Falta que las pantallas muestren el menú según el rol; no crear cuentas de vendedora hasta entonces. Desactivar una cuenta corta su sesión en el momento.
- Descuento por prenda solo en % (confirmado). Sin «Olvidé mi contraseña» y sin «Mi cuenta»; Cuentas es solo para administrar vendedoras.
- Los reportes no suman el local (fase 4).
- **Pantalla:** replicar el lienzo «Cobrar» del hilo de diseño cuando Fabrizio lo apruebe.
- **La Y41BT todavía no la tiene** (2026-12-25): la prueba de etiquetas en papel queda para entonces.
- **Cobrar sin botón «Cargar de la libreta»** (Fabrizio, comentario en el lienzo, 2026-12-25). El campo `fecha` del backend queda, sin usarse desde la pantalla.
- **Pantallas (2026-12-25): sin empezar a programar.** Este hilo pasa todo el panel, exacto al lienzo https://claude.ai/artifact/4189oSDRrGa3brWz8QYwAZ (45 pantallas; volver a bajarlo antes de empezar, puede cambiar). Orden: menú y componentes comunes (`layouts/Panel.astro`, `styles/panel.css`), Cobrar, Ventas del local y Caja, el resto. Las dudas de diseño van al hilo «Diseñar las pantallas del POS y panel».
- Del lienzo: menú oscuro #1E1C19 de 256 px, tipografía Figtree, acento #9C3D22, gris #625D55, papel #F5F4F1; grupos Punto de venta, Tienda online y Compartido. Ojo: la CSP propia del panel está en `middleware.ts`; ver si deja cargar Figtree.
- **Para retomar las pantallas:** leer primero `docs/diseno-panel-traspaso.md`; HTML y capturas del lienzo en `.cache/diseno-panel/`. Lo que hoy funciona y no está dibujado no se borra: preguntar al hilo de diseño dónde va. Qué ve la vendedora fuera de Punto de venta está sin definir (hoy el backend le cierra todo lo demás, por precaución; se abre moviendo la ruta arriba de `soloAdministrador`).
