# POS + tienda: comparación de bases e interfaces (2026-12-25)

Sigue a `plan-unificar-pos-y-tienda.md`. Lo ya decidido ahí no se repite: cobro web dentro de `/admin`, sin modo sin conexión, stock único, efectivo en el local, precio único por producto, `en_tienda` por producto, ventas del local en tablas propias, cierre de caja con conteo, sin factura, dos roles (administrador y vendedora; sus diferencias quedan pendientes).

Todo lo de abajo sale de leer el esquema y el código de los dos proyectos. Nada está implementado.

## 1. Las dos bases, tabla por tabla

| Tema | POS (SQLite, Prisma) | Tienda (D1, Drizzle) | Qué hacer al unir |
|---|---|---|---|
| Plata | `Decimal` en pesos | enteros en **centavos** | Todo en centavos (como la tienda) |
| Producto | `Producto`: nombre, descripción, `codigoInterno` (único), `codigoBarras`, `sku`, categoría, marca, `precioCosto`, `precioVenta`, `stockMinimo`, `activo` | `producto`: nombre, slug, categoría, marca, `precio_centavos`, `precio_oferta_centavos`, peso, SEO, `estado` (borrador/publicado), colecciones, materiales, fotos | Queda la ficha de la tienda. Se le suman **costo** y **en_tienda**. `codigoInterno`, `stockMinimo` y `activo` se descartan (la SKU y el estado ya cumplen) |
| Variante | `Variante`: nombre derivado, color y talle **en texto libre**, `sku`, `codigoBarras`; la **variante es opcional** en ventas y stock | `variante`: `talle_id`/`color_id` de tablas de opciones, `sku` obligatoria, `stock`, `activa`; la variante **siempre existe** | Queda la de la tienda + **`codigo_barras`** nuevo. Producto sin talle/color = una variante «Único» (así nada del cobro tiene el caso «sin variante») |
| Código de barras | En producto **y** en variante, la búsqueda del cobro mira código de barras, SKU y código interno | No existe | Solo en variante (`UNIQUE`, opcional). El cobro busca por código de barras o SKU |
| Stock | Tabla `Stock` por producto/variante/**depósito** + `MovimientoStock` (INGRESO, EGRESO, AJUSTE, VENTA, DEVOLUCION, TRANSFERENCIA…) con stock anterior/nuevo | Un número `variante.stock` con `CHECK (stock >= 0)` + `movimiento_stock` (`carga`, `ajuste`, `reserva`, `venta_local`…) | Queda el de la tienda (sin depósitos). El movimiento del local se llama `venta_local` y apunta a la venta. Ver §3 |
| Precio | Por producto, más `ListaPrecio`/`PrecioProducto` (hoy 0 listas) | Por producto, más oferta y promociones (`precioVigenteSql`) | Se descartan las listas. La oferta vigente aplica también en el local (ver pregunta 1) |
| Cliente | `Cliente` (nombre, documento, email, teléfono, límite de cuenta corriente), opcional en la venta | `clienta` (cuenta creada con el pedido: email, nombre, teléfono, DNI) y el pedido exige todos los datos | Cobro sin clienta por defecto. Cliente opcional (pregunta 3) |
| Cuenta corriente | `MovimientoCuentaCorriente` (saldo a favor por notas de crédito, ventas a cuenta) | No existe | **Afuera de la primera versión** (hay 0 filas) |
| Venta | `Venta` + `ItemVenta` (con **costo congelado**, descuento por ítem) + `Pago` (varios medios, cuotas, recargo, referencia) + estado COMPLETADA/ANULADA | `pedido` + `pedido_item` + `pago`; flujo de estados con reserva, envío, emails | Venta del local en **tablas propias** (§3). `pedido` no se toca |
| Medios de pago | Tabla `MedioPago`: crédito, débito, efectivo, MP, QR, saldo a favor, transferencia | `metodo_pago` en el pedido: mercado_pago / transferencia | Tabla chica `medio_pago_local` editable. «Saldo a favor» sale por ahora |
| Caja | `Caja` (apertura, cierre declarado, cierre sistema, diferencia; **una sola abierta a la vez**) + `MovimientoCaja` | No existe | Se trae tal cual, simplificada (§3) |
| Devoluciones | `Devolucion` + `ItemDevolucion` (cambio de talle, de producto, reintegro, nota de crédito) | `solicitud_postventa` para la web (flujo con la clienta) | Fase posterior; en el local es más simple (pregunta 5) |
| Compras / proveedores | `Compra`, `ItemCompra`, `Proveedor` | La tienda tiene `marca` como «marca o distribuidor» solo en el panel | Afuera por ahora. La marca/distribuidor ya cubre lo que se usa |
| Usuarios | `Usuario` + `Rol` (3 roles), cambio de contraseña obligatorio, bloqueo | `admin` + `sesion` (cookie `__Host-sesion`), rate limit de login | Queda el login de la tienda + `admin.rol`; falta pasar el «cambio obligatorio» si se quiere (pregunta menor) |
| Auditoría | `LogAuditoria` (quién hizo qué) | `historial_estado` + `movimiento_stock.admin_id` | No se copia: cada venta y cada movimiento guarda **quién** (`admin_id`). Alcanza para el uso |
| Reportes | 10: ventas, productos, inventario, clientes, cajeros, caja, medios de pago, ganancias, devoluciones, auditoría | Resumen, ventas (día, mes, productos, pagos, zonas, marcas), exportaciones | Un solo Reportes con filtro **canal** (§4). Ganancias solo si hay costo |
| Datos reales | **0 productos, 0 ventas** | Catálogo en producción | Nada que migrar |

## 2. Diferencias que complican (y cómo se resuelven)

1. **Dinero: pesos decimales vs centavos enteros.** Se unifica en centavos. El POS ya redondea a mano con tolerancias (`TOLERANCIA_CENTAVOS`); con enteros desaparece ese problema.
2. **La tienda nunca guardó el costo.** El POS sí (para ganancias). Sumar `producto.precio_costo_centavos` (solo panel, nunca en la API pública) y congelarlo en cada venta del local. Para la web también se podría, así que el reporte de ganancias cubre los dos canales (pregunta 2).
3. **Stock con `CHECK (stock >= 0)`** y el POS descuenta en una transacción larga con varios `await`. En D1 se hace como la tienda hoy: un `d1.batch` (la venta, sus ítems, los pagos, las bajas de stock y los movimientos juntos, todo o nada). Si falta stock, el `CHECK` hace fallar el lote y se avisa «no hay stock de X». Resuelve la venta de la última unidad por la web y el local a la vez, sin código extra.
4. **Variante opcional vs obligatoria**: el POS acepta producto sin variantes; la tienda no. Regla: todo producto tiene al menos una variante.
5. **Colores y talles**: en el POS son texto libre; en la tienda son tablas (`talle`, `color`) con orden. Como el POS no tiene datos, no hay nada que traducir.
6. **Una sola caja abierta (POS) con varias vendedoras**: se mantiene una única caja abierta, que es lo normal con un solo cajón de plata. Cada venta guarda quién la hizo (pregunta 4).
7. **Numeración**: web `SUK-0012`; POS `0001-00000123`. Para el local `LOC-0001` (sin pretender ser factura).

## 3. Cómo queda la base unida

Todo son migraciones nuevas sobre la tienda (la numeración se confirma contra staging, que ya tiene la 0017; ver §6).

**Cambios a tablas que existen**

| Tabla | Cambio |
|---|---|
| `producto` | `en_tienda INTEGER NOT NULL DEFAULT 1`, `precio_costo_centavos INTEGER` (solo admin) |
| `variante` | `codigo_barras TEXT` con índice único parcial (`WHERE codigo_barras IS NOT NULL`) |
| `admin` | `rol TEXT NOT NULL DEFAULT 'administrador'` (`administrador` / `vendedora`) |
| `movimiento_stock` | `venta_local_id INTEGER` (nulo salvo `venta_local`) |
| `pedido.canal` | ya existe (`web`/`manual`); se usa solo para los pedidos con envío o link de pago |

**Tablas nuevas**

```
medio_pago_local   (id, nombre, activo, requiere_referencia)       -- efectivo, débito, crédito, transferencia, QR/MP
caja               (id, abierta_por, cerrada_por, monto_apertura_centavos, monto_cierre_declarado_centavos,
                    monto_cierre_sistema_centavos, diferencia_centavos, abierta_en, cerrada_en, observaciones,
                    abierta INTEGER)  -- UNIQUE parcial sobre abierta=1: solo una abierta
movimiento_caja    (id, caja_id, tipo ['ingreso','egreso','retiro'], monto_centavos, concepto, admin_id, creado_en)
venta_local        (id, numero 'LOC-0001', caja_id, admin_id, clienta_id NULL, nombre_cliente NULL,
                    subtotal_centavos, descuento_centavos, total_centavos, estado ['completada','anulada'],
                    motivo_anulacion, fecha_real NULL, creado_en)   -- fecha_real = la de la libreta
venta_local_item   (id, venta_id, variante_id, nombre_producto, talle, color, sku, cantidad,
                    precio_unitario_centavos, costo_unitario_centavos, descuento_centavos)  -- todo congelado como en pedido_item
venta_local_pago   (id, venta_id, medio_pago_id, monto_centavos, cuotas NULL, recargo_centavos, referencia)
```

Como en `pedido_item`, el ítem guarda nombre, talle, color y SKU **copiados** para que renombrar un producto no cambie ventas viejas.

**Una vista para los reportes**, así las consultas de hoy no se duplican:

```
CREATE VIEW venta_linea AS                     -- una fila por prenda vendida, de los dos canales
  SELECT 'web' canal, p.creado_en fecha, p.estado, pi.variante_id, pi.nombre_producto, pi.cantidad,
         pi.precio_unitario_centavos precio, NULL costo, p.metodo_pago medio, p.id venta
    FROM pedido_item pi JOIN pedido p ON p.id = pi.pedido_id
  UNION ALL
  SELECT 'local', coalesce(v.fecha_real, v.creado_en), v.estado, i.variante_id, i.nombre_producto, i.cantidad,
         i.precio_unitario_centavos, i.costo_unitario_centavos, <medio principal>, v.id
    FROM venta_local_item i JOIN venta_local v ON v.id = i.venta_id;
```

`reportes.service.ts` hoy consulta `pedido` en todos lados (`VENDIDO`, `EN_PERIODO`). El cambio es leer de la vista y filtrar por canal. Lo que depende del envío (zonas) sigue siendo solo de la web.

**Qué descuenta stock y cuándo (resumen):**
- Web: reserva al crear el pedido (como hoy). Local: baja al cobrar. Anular una venta del local (solo con su caja abierta, regla del POS) devuelve el stock con un movimiento `devolucion_local`.
- «Stock disponible» que ve el cobro = `variante.stock` (la reserva de la web ya lo descuenta, según el comentario de `0001_esquema_inicial.sql`).

**El botón «Mostrar en la tienda»** (`en_tienda`): la web lo filtra en los 5 lugares donde hoy filtra `estado = 'publicado'` (catálogo, cabecera, alertas, carritos, reportes). Se centraliza en una sola condición para no olvidar ninguno. Un producto con `en_tienda = 0` no exige foto ni categoría visible en la web.

## 4. Cómo se mezclan las interfaces

**Hechos de las dos pantallas**
- El panel de la tienda son **páginas Astro con formularios** y pequeñas «islas» de Preact (editor de portada, carga rápida, venta manual). Menú lateral en `layouts/Panel.astro`, estilo TailAdmin, mobile-first, íconos Lucide.
- El POS es una **SPA de React** (react-router, react-query, zustand, shadcn) con 4.700 líneas: cobro (330), modal de cobro (275), caja (230), devoluciones (475), productos (1.040) y 10 reportes.
- Mezclarlas **no** significa meter React dentro del panel: serían dos frameworks, más JavaScript y problemas con la CSP por huellas. La pantalla de cobro se **reescribe como isla de Preact** con la lógica de `VentaPage.tsx`/`CobroModal.tsx` como guía, y las demás pantallas se rehacen con los componentes del panel (`Tarjeta`, `Pestanas`, `Estado`, `Interruptor`, `Vacio`…).

**Navegación (Shopify: canal de venta; Tiendanube: «Cobrar» aparte):** arriba del menú lateral, un selector de dos pestañas **Local | Tienda online**. Cada una cambia el menú de abajo.

```
 [ Local ]  [ Tienda online ]            ← selector arriba del menú
 ───────────────────────────────────────────────────────────
 LOCAL                                 TIENDA ONLINE
  Cobrar          (pantalla completa)   Inicio
  Ventas del local                      Ventas (pedidos web) · Carritos · Post-venta · Clientas
  Caja                                  Editar página · Promociones · Envíos · Emails · Textos
  Devoluciones (después)                Redirecciones
 ── COMPARTIDO (aparece en las dos) ──
  Productos · Categorías · Colecciones · Talles y colores · Stock · Etiquetas · Reportes
  ─ Configuración y Cuentas (solo administrador)
```

Un mismo producto se ve y se edita desde cualquiera de las dos pestañas (es la misma pantalla). La vendedora solo ve la pestaña **Local → Cobrar** (y lo que se defina después con los roles).

**Pantallas del POS → dónde caen**

| Pantalla del POS | Destino |
|---|---|
| Ventas (cobro) | **Local → Cobrar**: isla de Preact a ancho completo (`ancho`), foco fijo en el buscador/lector, grilla de resultados, carrito a la derecha, botón Cobrar (pago mixto, recargo, vuelto) |
| Caja / Reporte de caja | **Local → Caja**: apertura, ingresos/egresos, cierre con conteo y diferencia |
| Ventas (reporte) | **Local → Ventas del local** + filtro canal en Reportes |
| Productos (1.040 líneas) | Se **descarta**: la ficha de la tienda ya es más completa. Se le suman código de barras por variante, costo, interruptor «Mostrar en la tienda» y botón «Imprimir etiquetas» |
| Devoluciones | Fase 5 |
| Usuarios | **Configuración → Cuentas** (alta, rol, activa) |
| Reportes (10) | Un Reportes: Ventas, Productos, Medios de pago, Inventario, Caja, Ganancias (los de clientes/cajeros/auditoría quedan para después) |
| Login/cambio de contraseña | El login actual de la tienda |

**Cobrar en el celular o la tablet:** la pantalla de cobro es de dos columnas en escritorio y una columna con carrito plegable en el celular (el panel ya es mobile-first). El lector de código de barras funciona como teclado: un campo con foco permanente y Enter agrega al carrito.

## 5. Riesgos y topes (costo cero)

- **CPU de 10 ms**: las pantallas Astro del panel arman HTML por pedido. El cobro evita eso: la isla baja el catálogo una vez (≈190 prendas, unos 30–50 KB) y busca en el navegador; el servidor solo recibe la venta. Habrá que medir la respuesta del `POST` de venta (un `d1.batch` con ~10 sentencias).
- **D1 gratis**: una venta ≈ 6–15 escrituras (venta, ítems, pagos, stock, movimientos). Con 100 ventas diarias son < 1.500 de las 100.000 permitidas.
- **El estado actual de la PC**: el CLAUDE.md avisa que el código de esta PC está **atrasado respecto de staging** (falta la 0017 y arreglos sin commitear en la MacBook). **No conviene escribir la primera migración hasta tener el código de staging acá**, o los números chocan.

## 6. Qué falta definir (preguntas nuevas, con recomendación)

Solo lo que no estaba en el plan ni surge del código. Las diferencias entre roles siguen pendientes, como pediste.

1. **Precio en el local: ¿aplica la oferta y las promociones de la web?** Hoy el precio vigente de la web puede ser una oferta o una promoción. **Recomiendo** que el cobro use el mismo precio vigente que la web (oferta incluida) y que los cupones y promociones por código queden solo en la web; el descuento manual en el cobro se mantiene (en $ o %). Evita que una prenda cueste distinto en el local y online.
2. **Costo de las prendas:** el POS lo guarda y la tienda no. **Recomiendo** cargarlo (solo administrador, nunca público) para tener ganancias de local y web; es un campo en la ficha y en la Carga rápida. Si no lo usás, se omite y se pierde solo el reporte de ganancias.
3. **Clientas en el local:** ¿querés registrar a quién le vendés (para historial, o sumarla a novedades)? **Recomiendo** cobro **sin cliente por defecto**, con un campo opcional (nombre y teléfono) que no obligue a nada y se pueda unir a `clienta` si deja email.
4. **Una caja para todas o una por vendedora?** El POS permite una sola abierta a la vez. **Recomiendo** una sola caja (un solo cajón) y que cada venta guarde quién la hizo; el reporte de «ventas por vendedora» sale igual.
5. **Cambios y devoluciones en el local:** ¿cómo los resolvés hoy? (cambio de talle, reintegro, nota de crédito). **Recomiendo** empezar con **anular la venta** (solo con la caja abierta) y registrar un cambio como anulación + venta nueva; recién después sumar notas de crédito/saldo a favor si resulta frecuente.
6. **Cuotas y recargo de tarjeta:** el POS soporta cuotas y recargo. ¿Se cobra recargo por pagar en cuotas? **Recomiendo** no pedirlo en la primera versión (monto y medio de pago; cuotas y referencia opcionales como texto) y sumarlo si lo usás.
7. **Códigos de barras:** ¿las prendas traen código de fábrica o hay que inventarlos? **Recomiendo** generar un código interno para toda variante y aceptar el de fábrica cuando exista (se escanea y se guarda en el mismo campo).
8. **Ticket de venta:** además de las etiquetas, ¿necesitás ticket impreso? **Recomiendo** un ticket simple en la misma impresora o una hoja comprobante, y «sin ticket» por WhatsApp/pantalla si no hace falta. Cuál impresora para el ticket decide el formato.
9. **Antes de empezar:** ¿traigo acá el código de staging de la MacBook (o lo sincronizás vos) para no chocar migraciones? **Es el único bloqueante** para escribir la fase 1.

## 7. Orden de trabajo ajustado por lo que apareció

1. **Fase 0**: sincronizar el código con staging y respaldar la base de staging.
2. **Fase 1**: `codigo_barras`, `en_tienda`, costo, `admin.rol` y el filtro centralizado de la web.
3. **Fase 2**: etiquetas (probar con la Y41BT).
4. **Fase 3**: tablas de venta/caja + pantalla Cobrar + selector Local | Tienda online.
5. **Fase 4**: Caja y la vista `venta_linea` con Reportes por canal.
6. **Fase 5**: devoluciones/cambios, ganancias, cuentas con roles finos.

## 8. Respuestas de Fabrizio (2026-12-25)

1. Precio del local = precio vigente de la web (oferta incluida). Sí.
2. Costo por producto, solo administrador. Sí.
3. Cobro sin cliente por defecto. Ok.
4. **Una sola caja** para todas.
6. **Sin recargo por cuotas**: el descuento se define en el momento, con un **% de descuento en el carrito** del cobro.
8. Ticket simple.
7. Códigos internos para todos y **un solo código por prenda** (mismo en la tienda y el POS): ver abajo.

**Corrección al §3: no hay columna `codigo_barras`.** El código de barras **es la SKU** (`variante.sku`, que ya es obligatoria y única). Se imprime en Code128, que acepta cualquier texto. Se descarta `variante.codigo_barras` y `producto.codigoInterno` del POS. La SKU hoy solo se ve en el panel (remito y detalle del pedido), no la ven las clientas, así que cambiar cómo se genera no afecta la web.
- Hoy se genera `SLUG-T{talle}-C{color}` (largo, depende de ids). Para variantes nuevas: código corto numérico secuencial (6 dígitos), que entra bien en una etiqueta de 40×30.
- Variantes ya cargadas: conservan su SKU; se pueden reimprimir como están (Code128 sirve) o regenerar con una herramienta única antes de imprimir etiquetas.
- Con código de fábrica (EAN): se escanea y se guarda como SKU de esa variante.
- Una vez impresa la etiqueta, la SKU queda bloqueada para edición (cambiarla invalidaría las etiquetas ya pegadas).

**Cambios y devoluciones (pregunta 5):** lo habitual (Shopify POS, Tiendanube) es un solo paso «Cambio»: se elige la venta original, se marca lo que vuelve (el stock sube), se agrega lo nuevo y se cobra o se devuelve la **diferencia**. Sin saldo a favor ni cuentas: si la diferencia es a favor de la clienta, sale plata de la caja (egreso con motivo). Plan: primera versión con «Anular venta»; luego el botón «Cambio» como una sola pantalla (fase 5).
