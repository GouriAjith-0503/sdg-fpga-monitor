-- Add FPGA status classification columns and region selector
-- Status codes: 0 = Good, 1 = Warning, 2 = Critical
-- Region codes: 0 = Tropical, 1 = Arid, 2 = Temperate, 3 = Continental

ALTER TABLE readings ADD COLUMN temp_status INTEGER DEFAULT 0;
ALTER TABLE readings ADD COLUMN hum_status INTEGER DEFAULT 0;
ALTER TABLE readings ADD COLUMN air_status INTEGER DEFAULT 0;
ALTER TABLE readings ADD COLUMN water_status INTEGER DEFAULT 0;
ALTER TABLE readings ADD COLUMN region INTEGER DEFAULT 0;
