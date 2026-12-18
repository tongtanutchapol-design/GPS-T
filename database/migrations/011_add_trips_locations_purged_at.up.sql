-- Set when the retention job deletes a trip's GPS points; the stored distance is then final.
ALTER TABLE trips ADD COLUMN locations_purged_at DATETIME(3) NULL AFTER last_activity_at;
