-- Efectivo que queda en el cajón al cerrar: es lo que se propone para abrir al día siguiente.
ALTER TABLE caja ADD COLUMN dejado_centavos INTEGER CHECK (dejado_centavos >= 0);
UPDATE medio_pago_local SET nombre = 'QR' WHERE nombre = 'Mercado Pago';
