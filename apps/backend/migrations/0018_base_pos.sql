-- Base común con el cobro del local.
-- en_tienda = 0: el producto se vende solo en el local (no aparece en la web y no pide fotos para venderse).
-- precio_costo_centavos: solo del panel, nunca en la API pública; sirve para ganancias.
-- admin.rol: administrador ve todo; vendedora solo el cobro del local.
ALTER TABLE producto ADD COLUMN en_tienda INTEGER NOT NULL DEFAULT 1 CHECK (en_tienda IN (0, 1));
ALTER TABLE producto ADD COLUMN precio_costo_centavos INTEGER CHECK (precio_costo_centavos IS NULL OR precio_costo_centavos >= 0);
ALTER TABLE admin ADD COLUMN rol TEXT NOT NULL DEFAULT 'administrador' CHECK (rol IN ('administrador', 'vendedora'));
