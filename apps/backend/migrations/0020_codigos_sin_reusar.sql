-- El código de una variante borrada no se vuelve a usar: puede seguir impreso en la etiqueta de una prenda.
CREATE TABLE codigo_borrado (sku TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TRIGGER variante_codigo_borrado AFTER DELETE ON variante BEGIN
  INSERT OR IGNORE INTO codigo_borrado (sku) VALUES (OLD.sku);
END;
