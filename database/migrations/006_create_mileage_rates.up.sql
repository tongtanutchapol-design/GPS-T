CREATE TABLE mileage_rates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  vehicle_type VARCHAR(30) NOT NULL,
  rate_per_km DECIMAL(10,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'THB',
  effective_from DATETIME(3) NOT NULL,
  effective_to DATETIME(3) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_mileage_rates_lookup (vehicle_type, is_active, effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Business default: Personal Car, 5.00 THB/KM.
INSERT INTO mileage_rates (vehicle_type, rate_per_km, currency, effective_from)
VALUES ('PERSONAL_CAR', 5.00, 'THB', '2000-01-01 00:00:00.000');
