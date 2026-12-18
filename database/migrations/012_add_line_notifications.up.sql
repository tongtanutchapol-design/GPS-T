-- LINE notifications: each user's own LINE user ID (messages go only to the trip's owner),
-- and when the "trip still recording" reminder was sent, so it is sent once per trip.
ALTER TABLE users ADD COLUMN line_user_id VARCHAR(33) NULL AFTER role;
ALTER TABLE trips ADD COLUMN long_trip_notified_at DATETIME(3) NULL AFTER locations_purged_at;
