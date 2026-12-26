-- Todas las variantes pasan al código de 6 dígitos (SKU = código de barras): la SKU vieja, con letras, no entra como código de
-- barras en una etiqueta de 40 × 30. Sigue la numeración donde quedó. Los pedidos guardan su propia copia de la SKU: no cambian.
CREATE TABLE codigo_nuevo AS
  SELECT id, printf('%06d', (SELECT coalesce(max(CAST(sku AS INTEGER)), 0) FROM variante WHERE sku GLOB '[0-9][0-9][0-9][0-9][0-9][0-9]')
                            + row_number() OVER (ORDER BY producto_id, id)) AS sku
    FROM variante WHERE sku NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9]';
UPDATE variante SET sku = (SELECT c.sku FROM codigo_nuevo c WHERE c.id = variante.id) WHERE id IN (SELECT id FROM codigo_nuevo);
DROP TABLE codigo_nuevo;
