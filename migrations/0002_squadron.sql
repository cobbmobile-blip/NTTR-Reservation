-- The squadron that made the booking (from the booker's Discord role, or picked on the form).
ALTER TABLE bookings ADD COLUMN squadron TEXT;
