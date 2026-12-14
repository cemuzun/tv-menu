-- Additive. Existing rows keep landscape orientation and gain fit = contain,
-- which is how the player already draws images.
ALTER TABLE screens ADD COLUMN fit TEXT NOT NULL DEFAULT 'contain';
