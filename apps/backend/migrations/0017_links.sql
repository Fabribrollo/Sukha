-- Página /links de la tienda (la que se pone en la bio de Instagram): una lista ordenable de botones. `icono` elige el dibujo;
-- 'personalizado' usa el de un link genérico. `activo` = 0 lo oculta de la página sin borrarlo.
CREATE TABLE link (
  id         INTEGER PRIMARY KEY,
  titulo     TEXT    NOT NULL,
  url        TEXT    NOT NULL,
  icono      TEXT    NOT NULL DEFAULT 'personalizado' CHECK (icono IN ('instagram', 'google', 'facebook', 'whatsapp', 'tiktok', 'tienda', 'ubicacion', 'email', 'personalizado')),
  orden      INTEGER NOT NULL DEFAULT 0,
  activo     INTEGER NOT NULL DEFAULT 1,
  creado_en  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
