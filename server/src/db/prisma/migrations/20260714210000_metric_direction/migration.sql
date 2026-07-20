-- Metric.higherIsBetter (Boolean) -> Metric.direction (three-way string).
-- Backfills existing rows so no data is lost: true -> higher_is_better, false -> lower_is_better.
-- (Neutral is only ever set by new content/API writes — e.g. height/weight resync from the content pack.)
ALTER TABLE "Metric" ADD COLUMN "direction" TEXT NOT NULL DEFAULT 'neutral';

UPDATE "Metric" SET "direction" = CASE WHEN "higherIsBetter" = 1 THEN 'higher_is_better' ELSE 'lower_is_better' END;

ALTER TABLE "Metric" DROP COLUMN "higherIsBetter";
