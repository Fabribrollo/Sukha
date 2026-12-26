-- Descuento propio de cada prenda en la venta del local. El subtotal de la venta ya lo trae restado; el descuento general va después.
ALTER TABLE venta_local_item ADD COLUMN descuento_porcentaje INTEGER NOT NULL DEFAULT 0 CHECK (descuento_porcentaje BETWEEN 0 AND 100);
-- Sobre toda la línea (precio × cantidad).
ALTER TABLE venta_local_item ADD COLUMN descuento_centavos INTEGER NOT NULL DEFAULT 0 CHECK (descuento_centavos BETWEEN 0 AND precio_unitario_centavos * cantidad);
