CREATE TABLE system_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  setting_key VARCHAR(100) NOT NULL,
  setting_value VARCHAR(255) NOT NULL,
  description VARCHAR(255) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_system_settings_key (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
  ('gps_min_accuracy_m', '30', 'Points with accuracy worse than this (meters) are REJECTED'),
  ('gps_min_distance_m', '5', 'Movement below this (meters) is not counted'),
  ('gps_max_speed_kmh', '160', 'Implied speed above this (km/h) is FLAGGED'),
  ('gps_max_gap_seconds', '120', 'A GPS gap longer than this starts a new segment (no distance across it)'),
  ('trip_interrupt_after_seconds', '600', 'A RECORDING trip with no activity for this long becomes INTERRUPTED'),
  ('gps_retention_days', '0', 'Delete GPS points of trips ended more than N days ago (0 = keep forever)'),
  ('registration_enabled', 'false', 'Allow new users to register (the first user can always register)');
