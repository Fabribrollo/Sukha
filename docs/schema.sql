-- Esquema vigente (migraciones 0001 a 0025). Solo lectura: se arma aplicando las migraciones de apps/backend/migrations.

CREATE TABLE categoria (
  id           INTEGER PRIMARY KEY,
  nombre       TEXT    NOT NULL,
  slug         TEXT    NOT NULL UNIQUE,
  guia_talles  TEXT    CHECK (guia_talles IS NULL OR json_valid(guia_talles)),
  orden        INTEGER NOT NULL DEFAULT 0,
  activa       INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1))
, padre_id INTEGER REFERENCES categoria(id), clave_imagen TEXT, seo_titulo TEXT, seo_descripcion TEXT);

CREATE TABLE coleccion (
  id      INTEGER PRIMARY KEY,
  nombre  TEXT    NOT NULL,
  slug    TEXT    NOT NULL UNIQUE,
  activa  INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1))
, seo_titulo TEXT, seo_descripcion TEXT);

CREATE TABLE producto (
  id                      INTEGER PRIMARY KEY,
  categoria_id            INTEGER NOT NULL REFERENCES categoria(id),
  nombre                  TEXT    NOT NULL,
  slug                    TEXT    NOT NULL UNIQUE,
  descripcion             TEXT,
  material                TEXT,
  cuidados                TEXT,
  precio_centavos         INTEGER NOT NULL CHECK (precio_centavos > 0),
  precio_oferta_centavos  INTEGER CHECK (precio_oferta_centavos IS NULL
                            OR (precio_oferta_centavos > 0 AND precio_oferta_centavos < precio_centavos)),
  peso_gramos             INTEGER CHECK (peso_gramos IS NULL OR peso_gramos > 0),
  estado                  TEXT    NOT NULL DEFAULT 'borrador'
                            CHECK (estado IN ('borrador', 'publicado', 'oculto')),
  creado_en               TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, destacado INTEGER NOT NULL DEFAULT 0 CHECK (destacado IN (0, 1)), marca_id INTEGER REFERENCES marca(id), seo_titulo TEXT, seo_descripcion TEXT, seo_imagen TEXT, en_tienda INTEGER NOT NULL DEFAULT 1 CHECK (en_tienda IN (0, 1)), precio_costo_centavos INTEGER CHECK (precio_costo_centavos IS NULL OR precio_costo_centavos >= 0));

CREATE TABLE producto_coleccion (
  producto_id   INTEGER NOT NULL REFERENCES producto(id)  ON DELETE CASCADE,
  coleccion_id  INTEGER NOT NULL REFERENCES coleccion(id) ON DELETE CASCADE,
  PRIMARY KEY (producto_id, coleccion_id)
) WITHOUT ROWID;

CREATE TABLE talle (
  id      INTEGER PRIMARY KEY,
  nombre  TEXT    NOT NULL UNIQUE,
  orden   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE color (
  id      INTEGER PRIMARY KEY,
  nombre  TEXT NOT NULL UNIQUE,
  -- D1 limita los patrones GLOB/LIKE a 50 bytes, por eso se valida en partes.
  hex     TEXT CHECK (hex IS NULL OR (length(hex) = 7 AND hex GLOB '#*' AND substr(hex, 2) NOT GLOB '*[^0-9A-Fa-f]*'))
, orden INTEGER NOT NULL DEFAULT 0);

CREATE TABLE variante (
  id              INTEGER PRIMARY KEY,
  producto_id     INTEGER NOT NULL REFERENCES producto(id),
  talle_id        INTEGER REFERENCES talle(id),
  color_id        INTEGER REFERENCES color(id),
  sku             TEXT    NOT NULL UNIQUE,
  stock           INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),  -- disponible para vender; la reserva ya lo descuenta
  activa          INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  actualizado_en  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE imagen (
  id                 INTEGER PRIMARY KEY,
  producto_id        INTEGER NOT NULL REFERENCES producto(id) ON DELETE CASCADE,
  color_id           INTEGER REFERENCES color(id),  -- NULL = foto general del producto
  clave              TEXT    NOT NULL UNIQUE,   -- clave en Workers KV
  orden              INTEGER NOT NULL DEFAULT 0,
  texto_alternativo  TEXT
, original TEXT, encuadre TEXT);

CREATE TABLE zona_envio (
  id                     INTEGER PRIMARY KEY,
  nombre                 TEXT    NOT NULL,
  transporte             TEXT    NOT NULL CHECK (transporte IN ('correo_argentino', 'andreani')),
  modalidad              TEXT    NOT NULL CHECK (modalidad IN ('domicilio', 'sucursal')),
  precio_centavos        INTEGER NOT NULL CHECK (precio_centavos >= 0),
  gratis_desde_centavos  INTEGER CHECK (gratis_desde_centavos IS NULL OR gratis_desde_centavos > 0),
  activa                 INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)), demora TEXT,
  UNIQUE (nombre, transporte, modalidad)
);

CREATE TABLE rango_cp (
  id             INTEGER PRIMARY KEY,
  zona_envio_id  INTEGER NOT NULL REFERENCES zona_envio(id) ON DELETE CASCADE,
  cp_desde       INTEGER NOT NULL CHECK (cp_desde BETWEEN 1000 AND 9999),
  cp_hasta       INTEGER NOT NULL CHECK (cp_hasta BETWEEN 1000 AND 9999),
  CHECK (cp_hasta >= cp_desde)
);

CREATE TABLE cupon (
  id               INTEGER PRIMARY KEY,
  codigo           TEXT    NOT NULL UNIQUE CHECK (codigo = upper(codigo)),
  tipo             TEXT    NOT NULL CHECK (tipo IN ('porcentaje', 'monto', 'envio_gratis')),
  valor            INTEGER NOT NULL DEFAULT 0 CHECK (valor >= 0),  -- % o centavos según tipo
  minimo_centavos  INTEGER NOT NULL DEFAULT 0 CHECK (minimo_centavos >= 0),
  usos_maximos     INTEGER CHECK (usos_maximos IS NULL OR usos_maximos > 0),
  usos             INTEGER NOT NULL DEFAULT 0 CHECK (usos >= 0 AND (usos_maximos IS NULL OR usos <= usos_maximos)),
  vence_en         TEXT,
  activo           INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_en        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (tipo <> 'porcentaje' OR valor BETWEEN 1 AND 100),
  CHECK (tipo <> 'monto' OR valor > 0)
);

CREATE TABLE clienta (
  id                   INTEGER PRIMARY KEY,
  email                TEXT    NOT NULL UNIQUE CHECK (email = lower(trim(email)) AND email LIKE '%_@_%._%'),
  nombre               TEXT,
  telefono             TEXT,
  dni                  TEXT,
  acepta_novedades     INTEGER NOT NULL DEFAULT 0 CHECK (acepta_novedades IN (0, 1)),
  acepta_novedades_en  TEXT,
  token_baja           TEXT    NOT NULL UNIQUE,  -- link para darse de baja de novedades
  creado_en            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (acepta_novedades = 0 OR acepta_novedades_en IS NOT NULL)
);

CREATE TABLE pedido (
  id                    INTEGER PRIMARY KEY,
  token_seguimiento     TEXT    NOT NULL UNIQUE,  -- aleatorio, va en el link de seguimiento
  clave_idempotencia    TEXT    NOT NULL UNIQUE,  -- evita pedidos duplicados por doble clic
  clienta_id            INTEGER NOT NULL REFERENCES clienta(id),
  estado                TEXT    NOT NULL DEFAULT 'pendiente_pago' CHECK (estado IN (
                          'pendiente_pago', 'pagado', 'en_preparacion', 'enviado', 'listo_para_retirar',
                          'entregado', 'cancelado', 'reembolsado', 'a_revisar')),
  -- Copia de los datos de contacto al momento de la compra
  nombre                TEXT    NOT NULL,
  email                 TEXT    NOT NULL,
  telefono              TEXT    NOT NULL,
  dni                   TEXT    NOT NULL,
  -- Entrega
  metodo_entrega        TEXT    NOT NULL CHECK (metodo_entrega IN ('domicilio', 'sucursal', 'retiro')),
  calle                 TEXT,
  altura                TEXT,
  piso_depto            TEXT,
  localidad             TEXT,
  provincia             TEXT,
  codigo_postal         TEXT,
  indicaciones          TEXT,
  sucursal_correo       TEXT,  -- nombre o código de la sucursal elegida
  zona_envio_id         INTEGER REFERENCES zona_envio(id),
  numero_seguimiento    TEXT,  -- del correo
  -- Pago y montos
  metodo_pago           TEXT    NOT NULL CHECK (metodo_pago IN ('mercadopago', 'transferencia')),
  subtotal_centavos     INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
  descuento_centavos    INTEGER NOT NULL DEFAULT 0 CHECK (descuento_centavos >= 0),
  envio_centavos        INTEGER NOT NULL DEFAULT 0 CHECK (envio_centavos >= 0),
  total_centavos        INTEGER NOT NULL CHECK (total_centavos >= 0),
  -- Facturación (opcional; solo si la compradora pide factura con CUIT)
  cuit                  TEXT,
  condicion_iva         TEXT CHECK (condicion_iva IS NULL OR condicion_iva IN (
                          'consumidor_final', 'monotributo', 'responsable_inscripto', 'exento')),
  factura_numero        TEXT,
  reserva_vence_en      TEXT,
  creado_en             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), ip_hash TEXT, nota_clienta TEXT, nota_interna TEXT, canal TEXT NOT NULL DEFAULT 'web' CHECK (canal IN ('web', 'whatsapp', 'instagram', 'otro')),
  CHECK (descuento_centavos <= subtotal_centavos),
  CHECK (total_centavos = subtotal_centavos - descuento_centavos + envio_centavos),
  CHECK (metodo_entrega <> 'domicilio' OR (
    calle IS NOT NULL AND altura IS NOT NULL AND localidad IS NOT NULL
    AND provincia IS NOT NULL AND codigo_postal IS NOT NULL AND zona_envio_id IS NOT NULL)),
  CHECK (metodo_entrega <> 'sucursal' OR (
    sucursal_correo IS NOT NULL AND provincia IS NOT NULL
    AND codigo_postal IS NOT NULL AND zona_envio_id IS NOT NULL)),
  CHECK (metodo_entrega <> 'retiro' OR zona_envio_id IS NULL),
  CHECK (estado <> 'pendiente_pago' OR reserva_vence_en IS NOT NULL)
);

CREATE TABLE pedido_item (
  id                        INTEGER PRIMARY KEY,
  pedido_id                 INTEGER NOT NULL REFERENCES pedido(id),
  variante_id               INTEGER NOT NULL REFERENCES variante(id),
  -- Copia al momento de la compra
  nombre_producto           TEXT    NOT NULL,
  talle                     TEXT,
  color                     TEXT,
  sku                       TEXT    NOT NULL,
  precio_unitario_centavos  INTEGER NOT NULL CHECK (precio_unitario_centavos >= 0),
  cantidad                  INTEGER NOT NULL CHECK (cantidad > 0),
  UNIQUE (pedido_id, variante_id)
);

CREATE TABLE pedido_descuento (
  id              INTEGER PRIMARY KEY,
  pedido_id       INTEGER NOT NULL REFERENCES pedido(id),
  tipo            TEXT    NOT NULL CHECK (tipo IN ('cupon', 'transferencia', 'promo')),
  cupon_id        INTEGER REFERENCES cupon(id),
  descripcion     TEXT    NOT NULL,
  monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),
  CHECK ((tipo = 'cupon') = (cupon_id IS NOT NULL))
);

CREATE TABLE pago (
  id                   INTEGER PRIMARY KEY,
  pedido_id            INTEGER NOT NULL REFERENCES pedido(id),
  proveedor            TEXT    NOT NULL CHECK (proveedor IN ('mercadopago', 'transferencia')),
  id_externo           TEXT,  -- id del pago en Mercado Pago; NULL en transferencias
  estado               TEXT    NOT NULL CHECK (estado IN ('pendiente', 'aprobado', 'rechazado', 'reembolsado')),
  monto_centavos       INTEGER NOT NULL CHECK (monto_centavos > 0),
  respuesta_proveedor  TEXT    CHECK (respuesta_proveedor IS NULL OR json_valid(respuesta_proveedor)),
  creado_en            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (proveedor, id_externo)  -- un aviso repetido no crea un segundo pago
);

CREATE TABLE solicitud_postventa (
  id                  INTEGER PRIMARY KEY,
  pedido_id           INTEGER NOT NULL REFERENCES pedido(id),
  tipo                TEXT    NOT NULL CHECK (tipo IN ('arrepentimiento', 'cambio', 'devolucion')),
  motivo              TEXT,
  estado              TEXT    NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'aprobada', 'rechazada', 'resuelta')),
  reembolso_centavos  INTEGER CHECK (reembolso_centavos IS NULL OR reembolso_centavos > 0),
  creado_en           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE solicitud_item (
  solicitud_id    INTEGER NOT NULL REFERENCES solicitud_postventa(id) ON DELETE CASCADE,
  pedido_item_id  INTEGER NOT NULL REFERENCES pedido_item(id),
  cantidad        INTEGER NOT NULL CHECK (cantidad > 0),
  PRIMARY KEY (solicitud_id, pedido_item_id)
) WITHOUT ROWID;

CREATE TABLE admin (
  id                INTEGER PRIMARY KEY,
  email             TEXT    NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  nombre            TEXT    NOT NULL,
  hash_contrasena   TEXT    NOT NULL,
  activo            INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  ultimo_acceso_en  TEXT,
  creado_en         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, rol TEXT NOT NULL DEFAULT 'administrador' CHECK (rol IN ('administrador', 'vendedora')), borrada INTEGER NOT NULL DEFAULT 0 CHECK (borrada IN (0, 1)));

CREATE TABLE sesion (
  token_hash  TEXT    PRIMARY KEY,
  admin_id    INTEGER NOT NULL REFERENCES admin(id) ON DELETE CASCADE,
  creado_en   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  vence_en    TEXT    NOT NULL
) WITHOUT ROWID;

CREATE TABLE historial_estado (
  id               INTEGER PRIMARY KEY,
  pedido_id        INTEGER NOT NULL REFERENCES pedido(id),
  admin_id         INTEGER REFERENCES admin(id),  -- NULL = cambio automático
  estado_anterior  TEXT,
  estado_nuevo     TEXT    NOT NULL,
  nota             TEXT,
  creado_en        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE movimiento_stock (
  id           INTEGER PRIMARY KEY,
  variante_id  INTEGER NOT NULL REFERENCES variante(id),
  pedido_id    INTEGER REFERENCES pedido(id),
  admin_id     INTEGER REFERENCES admin(id),
  tipo         TEXT    NOT NULL CHECK (tipo IN ('carga', 'reserva', 'liberacion', 'devolucion', 'ajuste', 'venta_local')),
  cantidad     INTEGER NOT NULL CHECK (cantidad <> 0),
  nota         TEXT,
  creado_en    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, venta_local_id INTEGER REFERENCES venta_local(id));

CREATE TABLE email_saliente (
  id                 INTEGER PRIMARY KEY,
  pedido_id          INTEGER REFERENCES pedido(id),
  destinatario       TEXT    NOT NULL,
  tipo               TEXT    NOT NULL,
  estado             TEXT    NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'enviado', 'fallido')),
  intentos           INTEGER NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  proximo_intento_en TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  enviado_en         TEXT,
  error              TEXT,
  creado_en          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE configuracion (
  clave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL CHECK (json_valid(valor))
) WITHOUT ROWID;

CREATE TABLE banner (
  id                 INTEGER PRIMARY KEY,
  clave              TEXT    NOT NULL UNIQUE,   -- imagen para escritorio
  clave_movil        TEXT    UNIQUE,            -- NULL = usa la de escritorio
  texto_alternativo  TEXT,
  enlace             TEXT,                      -- ruta interna, por ejemplo /categoria/vestidos
  orden              INTEGER NOT NULL DEFAULT 0,
  activo             INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  desde              TEXT,                      -- NULL = sin fecha de inicio
  hasta              TEXT,
  CHECK (desde IS NULL OR hasta IS NULL OR desde < hasta)
);

CREATE TABLE cache_externa (
  clave    TEXT PRIMARY KEY,
  valor    TEXT NOT NULL,
  vence_en TEXT NOT NULL
);

CREATE TABLE escalon_envio (
  zona_envio_id    INTEGER NOT NULL REFERENCES zona_envio(id) ON DELETE CASCADE,
  hasta_gramos     INTEGER NOT NULL CHECK (hasta_gramos IN (3000, 5000, 10000)),
  precio_centavos  INTEGER NOT NULL CHECK (precio_centavos >= 0),
  PRIMARY KEY (zona_envio_id, hasta_gramos)
);

CREATE TABLE marca (
  id     INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL COLLATE NOCASE UNIQUE
);

CREATE TABLE material (
  id     INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL COLLATE NOCASE UNIQUE
);

CREATE TABLE producto_material (
  producto_id INTEGER NOT NULL REFERENCES producto(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES material(id),
  PRIMARY KEY (producto_id, material_id)
);

CREATE TABLE redireccion (
  id          INTEGER PRIMARY KEY,
  desde       TEXT    NOT NULL UNIQUE,
  hacia       TEXT    NOT NULL,
  tipo        INTEGER NOT NULL DEFAULT 301 CHECK (tipo IN (301, 302)),
  automatica  INTEGER NOT NULL DEFAULT 0 CHECK (automatica IN (0, 1)),
  creado_en   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), visitas INTEGER NOT NULL DEFAULT 0,
  CHECK (desde <> hacia)
);

CREATE TABLE carrito_abandonado (
  id               INTEGER PRIMARY KEY,
  codigo           TEXT    NOT NULL UNIQUE,
  email            TEXT    NOT NULL UNIQUE,
  nombre           TEXT,
  telefono         TEXT,
  items            TEXT    NOT NULL,  -- JSON: [{ varianteId, cantidad }]
  total_centavos   INTEGER NOT NULL DEFAULT 0,
  estado           TEXT    NOT NULL DEFAULT 'sin_contactar' CHECK (estado IN ('sin_contactar', 'contactada', 'recuperada')),
  creado_en        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  contactado_en    TEXT
);

CREATE TABLE promocion (
  id            INTEGER PRIMARY KEY,
  nombre        TEXT    NOT NULL,
  tipo          TEXT    NOT NULL CHECK (tipo IN ('liquidacion', '2x1', '3x2')),
  porcentaje    INTEGER CHECK (porcentaje BETWEEN 1 AND 90),
  categoria_id  INTEGER REFERENCES categoria(id) ON DELETE CASCADE,
  coleccion_id  INTEGER REFERENCES coleccion(id) ON DELETE CASCADE,
  desde         TEXT,
  hasta         TEXT,
  activa        INTEGER NOT NULL DEFAULT 1,
  creado_en     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((categoria_id IS NULL) <> (coleccion_id IS NULL)),
  CHECK ((tipo = 'liquidacion') = (porcentaje IS NOT NULL))
);

CREATE TABLE link (
  id         INTEGER PRIMARY KEY,
  titulo     TEXT    NOT NULL,
  url        TEXT    NOT NULL,
  icono      TEXT    NOT NULL DEFAULT 'personalizado' CHECK (icono IN ('instagram', 'google', 'facebook', 'whatsapp', 'tiktok', 'tienda', 'ubicacion', 'email', 'personalizado')),
  orden      INTEGER NOT NULL DEFAULT 0,
  activo     INTEGER NOT NULL DEFAULT 1,
  creado_en  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE codigo_borrado (sku TEXT PRIMARY KEY) WITHOUT ROWID;

CREATE TABLE medio_pago_local (
  id           INTEGER PRIMARY KEY,
  nombre       TEXT    NOT NULL UNIQUE,
  es_efectivo  INTEGER NOT NULL DEFAULT 0 CHECK (es_efectivo IN (0, 1)),  -- solo el efectivo cuenta para el cierre de caja
  activo       INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  orden        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE caja (
  id                 INTEGER PRIMARY KEY,
  abierta            INTEGER NOT NULL DEFAULT 1 CHECK (abierta IN (0, 1)),
  abierta_por        INTEGER NOT NULL REFERENCES admin(id),
  abierta_en         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  apertura_centavos  INTEGER NOT NULL CHECK (apertura_centavos >= 0),
  cerrada_por        INTEGER REFERENCES admin(id),
  cerrada_en         TEXT,
  esperado_centavos  INTEGER,                                    -- efectivo que tenía que haber
  contado_centavos   INTEGER CHECK (contado_centavos >= 0),      -- efectivo que se contó
  nota               TEXT, dejado_centavos INTEGER CHECK (dejado_centavos >= 0),
  CHECK (abierta = 1 OR (cerrada_por IS NOT NULL AND cerrada_en IS NOT NULL AND esperado_centavos IS NOT NULL AND contado_centavos IS NOT NULL))
);

CREATE TABLE movimiento_caja (
  id              INTEGER PRIMARY KEY,
  caja_id         INTEGER NOT NULL REFERENCES caja(id),
  admin_id        INTEGER NOT NULL REFERENCES admin(id),
  tipo            TEXT    NOT NULL CHECK (tipo IN ('ingreso', 'egreso')),
  monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),
  concepto        TEXT    NOT NULL,
  creado_en       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE venta_local (
  id                    INTEGER PRIMARY KEY,
  clave_idempotencia    TEXT    NOT NULL UNIQUE,  -- un doble toque en «Cobrar» no cobra dos veces
  caja_id               INTEGER NOT NULL REFERENCES caja(id),
  admin_id              INTEGER NOT NULL REFERENCES admin(id),
  nombre_cliente        TEXT,
  telefono_cliente      TEXT,
  subtotal_centavos     INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
  descuento_porcentaje  INTEGER NOT NULL DEFAULT 0 CHECK (descuento_porcentaje BETWEEN 0 AND 100),
  descuento_centavos    INTEGER NOT NULL DEFAULT 0 CHECK (descuento_centavos BETWEEN 0 AND subtotal_centavos),
  total_centavos        INTEGER NOT NULL CHECK (total_centavos = subtotal_centavos - descuento_centavos),
  estado                TEXT    NOT NULL DEFAULT 'completada' CHECK (estado IN ('completada', 'anulada')),
  anulada_por           INTEGER REFERENCES admin(id),
  anulada_en            TEXT,
  motivo_anulacion      TEXT,
  fecha                 TEXT    NOT NULL,  -- cuándo se vendió: en las de la libreta es anterior a creado_en
  creado_en             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE venta_local_item (
  id                        INTEGER PRIMARY KEY,
  venta_id                  INTEGER NOT NULL REFERENCES venta_local(id),
  variante_id               INTEGER NOT NULL REFERENCES variante(id),
  -- Copia al momento de la venta
  nombre_producto           TEXT    NOT NULL,
  talle                     TEXT,
  color                     TEXT,
  sku                       TEXT    NOT NULL,
  precio_unitario_centavos  INTEGER NOT NULL CHECK (precio_unitario_centavos >= 0),
  costo_unitario_centavos   INTEGER,
  cantidad                  INTEGER NOT NULL CHECK (cantidad > 0), descuento_porcentaje INTEGER NOT NULL DEFAULT 0 CHECK (descuento_porcentaje BETWEEN 0 AND 100), descuento_centavos INTEGER NOT NULL DEFAULT 0 CHECK (descuento_centavos BETWEEN 0 AND precio_unitario_centavos * cantidad),
  UNIQUE (venta_id, variante_id)
);

CREATE TABLE venta_local_pago (
  id              INTEGER PRIMARY KEY,
  venta_id        INTEGER NOT NULL REFERENCES venta_local(id),
  medio_id        INTEGER NOT NULL REFERENCES medio_pago_local(id),
  monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),  -- lo que queda en la caja, sin el vuelto
  referencia      TEXT
);

CREATE INDEX producto_categoria_estado ON producto (categoria_id, estado);

CREATE INDEX producto_coleccion_coleccion ON producto_coleccion (coleccion_id);

CREATE UNIQUE INDEX variante_combinacion ON variante (producto_id, IFNULL(talle_id, 0), IFNULL(color_id, 0));

CREATE INDEX imagen_producto ON imagen (producto_id, orden);

CREATE INDEX rango_cp_busqueda ON rango_cp (cp_desde, cp_hasta);

CREATE INDEX pedido_vencimiento ON pedido (estado, reserva_vence_en);

CREATE INDEX pedido_clienta ON pedido (clienta_id, creado_en);

CREATE INDEX pedido_fecha ON pedido (creado_en);

CREATE INDEX pedido_item_variante ON pedido_item (variante_id);

CREATE INDEX pedido_descuento_pedido ON pedido_descuento (pedido_id);

CREATE INDEX pedido_descuento_cupon ON pedido_descuento (cupon_id);

CREATE UNIQUE INDEX un_cupon_por_pedido ON pedido_descuento (pedido_id) WHERE tipo = 'cupon';

CREATE INDEX pago_pedido ON pago (pedido_id);

CREATE INDEX solicitud_pedido ON solicitud_postventa (pedido_id);

CREATE INDEX historial_pedido ON historial_estado (pedido_id, creado_en);

CREATE INDEX movimiento_variante ON movimiento_stock (variante_id, creado_en);

CREATE INDEX movimiento_pedido ON movimiento_stock (pedido_id);

CREATE INDEX email_cola ON email_saliente (estado, proximo_intento_en);

CREATE INDEX pedido_ip_pendiente ON pedido (ip_hash, estado);

CREATE INDEX pedido_email_pendiente ON pedido (email, estado);

CREATE INDEX categoria_padre ON categoria (padre_id, orden);

CREATE INDEX producto_marca ON producto (marca_id);

CREATE INDEX producto_material_material ON producto_material (material_id);

CREATE INDEX carrito_abandonado_fecha ON carrito_abandonado (actualizado_en);

CREATE INDEX cache_externa_vence_en ON cache_externa (vence_en);

CREATE UNIQUE INDEX caja_una_abierta ON caja (abierta) WHERE abierta = 1;

CREATE INDEX movimiento_caja_caja ON movimiento_caja (caja_id);

CREATE INDEX venta_local_fecha ON venta_local (fecha);

CREATE INDEX venta_local_caja ON venta_local (caja_id);

CREATE INDEX venta_local_item_variante ON venta_local_item (variante_id);

CREATE INDEX venta_local_pago_venta ON venta_local_pago (venta_id);

CREATE TRIGGER variante_codigo_borrado AFTER DELETE ON variante BEGIN
  INSERT OR IGNORE INTO codigo_borrado (sku) VALUES (OLD.sku);
END;
