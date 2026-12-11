-- Perfil de catálogo solicitado por Kike el 10 de diciembre de 2026.
-- AC 7.3 kW es una etiqueta de perfil; no se afirma un SKU de fabricante.
-- Ejecutar únicamente sobre la base verificada de EVGreen. No es un fixture.
-- No modifica estaciones, cargadores, transacciones ni precios.
-- Conector físico pendiente de selección. SoC automático no documentado:
-- https://info-support.livoltek.com/2-Product-Material/2-ProductFiles/charger/robot/UM_ROBOT%20AC%20Charger_ES.pdf
-- El indicador manual/estimado no afecta el cobro por energía medida.
INSERT INTO charger_brands (
  brand, model, displayName, ocppVersion, ocppPasswordRequired, charge_type,
  defaultPowerKw, maxPowerKw, minChargingCurrentA, maxChargingCurrentA,
  defaultVoltage, phases, supportedConnectors, supportedMeasurands, energyUnit,
  supportsSoC, supportsPowerMeasurement, supportsCurrentMeasurement, supportsVoltageMeasurement,
  supportsRemoteStart, supportsRemoteStop, supportsReset, supportsReservation,
  supportsSmartCharging, supportsFirmwareUpdate, ocppConfig, meterValueInterval, notes, isActive
)
SELECT
  'LIVOLTEK', 'AC 7.3 kW', 'LIVOLTEK AC 7.3 kW', '1.6', 0, 'AC',
  7.30, 7.30, 6, 32, 230, 1, JSON_ARRAY(), JSON_ARRAY('Energy.Active.Import.Register'), 'Wh',
  0, 0, 0, 0, 1, 1, 0, 0, 0, 0,
  JSON_OBJECT('profileStatus', 'baseline', 'requiresConnectorSelection', JSON_EXTRACT('true', '$'),
    'socMode', 'manual_estimated', 'capabilitiesVerifiedOnDevice', JSON_EXTRACT('false', '$'),
    'documentationUrl', 'https://info-support.livoltek.com/2-Product-Material/2-ProductFiles/charger/robot/UM_ROBOT%20AC%20Charger_ES.pdf'),
  30,
  'Perfil base AC 7.3 kW. Seleccione el conector físico del equipo: no se crean enchufes por compatibilidad. SoC manual/estimado; lectura automática del vehículo no documentada. El cobro usa energía medida, no el porcentaje estimado. Medición eléctrica y comandos OCPP a validar con el equipo; este perfil no configura su red ni confirma conexión.',
  1
WHERE NOT EXISTS (
  SELECT 1 FROM charger_brands WHERE UPPER(brand) = 'LIVOLTEK' AND model = 'AC 7.3 kW'
);
