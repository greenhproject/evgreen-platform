-- Append-only document enum: preserve ordinal values for all existing documents.
ALTER TABLE `space_feasibility_documents`
  MODIFY COLUMN `document_type` enum('IDENTIDAD_NATURAL','CAMARA_COMERCIO','IDENTIDAD_REPRESENTANTE','TRADICION_LIBERTAD','RECIBO_ENERGIA','AUTORIZACION_OPERADOR_RED') NOT NULL;

-- Existing requests retain v1; new application requests explicitly insert v2.
ALTER TABLE `space_feasibility_requests`
  ADD COLUMN `requirements_version` int NOT NULL DEFAULT 1;
