-- Unifica "Chaleco Bordado Vintage" (34) y "Chaleco Bordado Azul" (35) como un solo
-- producto con variantes de color (Negro / Azul); y 36 + Dorado (164) en otro.
-- Foto principal: la de Negro (imagen 102). Azul: fotos 105-107.
-- Respaldo previo: backups/sukha-staging.sql

-- 34: color Negro en variantes y fotos
UPDATE variante SET color_id = 1 WHERE producto_id = 34 AND id IN (36, 224);
UPDATE imagen   SET color_id = 1 WHERE producto_id = 34;

-- 35 -> 34 (variante Azul talle L, igual que la Negro, stock 0)
UPDATE variante SET producto_id = 34, talle_id = 4, color_id = 6, sku = 'P34-T4-C6' WHERE id = 37;
UPDATE imagen   SET producto_id = 34, color_id = 6, orden = orden + 3 WHERE producto_id = 35;
UPDATE producto SET estado = 'oculto' WHERE id = 35;
INSERT OR REPLACE INTO redireccion (desde, hacia, tipo, automatica)
  VALUES ('/producto/chaleco-bordado-azul-1288i', '/producto/chaleco-bordado-vintage-16n8a', 301, 1);

-- 36 "Chaleco Bordado" (negro) + 164 "Chaleco Bordado Dorado": mismo modelo (mismo bordado),
-- un solo producto (36, precio $49.000) con colores Negro / Dorado. Foto principal: la de Negro.
UPDATE variante SET color_id = 1 WHERE id = 38;
UPDATE imagen   SET color_id = 1 WHERE producto_id = 36;
UPDATE variante SET producto_id = 36, color_id = 20, sku = 'P36-T0-C20' WHERE id = 214;
UPDATE imagen   SET producto_id = 36, color_id = 20, orden = orden + (SELECT count(*) FROM imagen WHERE producto_id = 36) WHERE producto_id = 164;
UPDATE producto SET estado = 'oculto' WHERE id = 164;
INSERT OR REPLACE INTO redireccion (desde, hacia, tipo, automatica)
  VALUES ('/producto/chaleco-bordado-dorado-1u3qn', '/producto/chaleco-bordado-2gkdi', 301, 1);
