-- Ventas del local y caja. Van aparte de `pedido`: no tienen envío, reserva, vencimiento ni emails.
CREATE TABLE medio_pago_local (
  id           INTEGER PRIMARY KEY,
  nombre       TEXT    NOT NULL UNIQUE,
  es_efectivo  INTEGER NOT NULL DEFAULT 0 CHECK (es_efectivo IN (0, 1)),  -- solo el efectivo cuenta para el cierre de caja
  activo       INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  orden        INTEGER NOT NULL DEFAULT 0
);
INSERT INTO medio_pago_local (nombre, es_efectivo, orden) VALUES
  ('Efectivo', 1, 1), ('Débito', 0, 2), ('Crédito', 0, 3), ('Transferencia', 0, 4), ('Mercado Pago', 0, 5);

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
  nota               TEXT,
  CHECK (abierta = 1 OR (cerrada_por IS NOT NULL AND cerrada_en IS NOT NULL AND esperado_centavos IS NOT NULL AND contado_centavos IS NOT NULL))
);
-- Una sola caja abierta a la vez.
CREATE UNIQUE INDEX caja_una_abierta ON caja (abierta) WHERE abierta = 1;

CREATE TABLE movimiento_caja (
  id              INTEGER PRIMARY KEY,
  caja_id         INTEGER NOT NULL REFERENCES caja(id),
  admin_id        INTEGER NOT NULL REFERENCES admin(id),
  tipo            TEXT    NOT NULL CHECK (tipo IN ('ingreso', 'egreso')),
  monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),
  concepto        TEXT    NOT NULL,
  creado_en       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX movimiento_caja_caja ON movimiento_caja (caja_id);

-- El número visible (LOC-0001) se arma en la aplicación a partir del id.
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
CREATE INDEX venta_local_fecha ON venta_local (fecha);
CREATE INDEX venta_local_caja ON venta_local (caja_id);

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
  cantidad                  INTEGER NOT NULL CHECK (cantidad > 0),
  UNIQUE (venta_id, variante_id)
);
CREATE INDEX venta_local_item_variante ON venta_local_item (variante_id);

CREATE TABLE venta_local_pago (
  id              INTEGER PRIMARY KEY,
  venta_id        INTEGER NOT NULL REFERENCES venta_local(id),
  medio_id        INTEGER NOT NULL REFERENCES medio_pago_local(id),
  monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),  -- lo que queda en la caja, sin el vuelto
  referencia      TEXT
);
CREATE INDEX venta_local_pago_venta ON venta_local_pago (venta_id);

ALTER TABLE movimiento_stock ADD COLUMN venta_local_id INTEGER REFERENCES venta_local(id);
