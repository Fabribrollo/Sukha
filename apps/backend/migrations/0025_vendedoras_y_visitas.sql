-- Borrar una vendedora le saca el acceso y libera su email, pero la fila queda: sus ventas y cierres siguen con su nombre.
ALTER TABLE admin ADD COLUMN borrada INTEGER NOT NULL DEFAULT 0 CHECK (borrada IN (0, 1));
-- Cuántas veces alguien entró por una dirección vieja.
ALTER TABLE redireccion ADD COLUMN visitas INTEGER NOT NULL DEFAULT 0;
