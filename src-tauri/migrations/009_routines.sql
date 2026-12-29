-- No project, evidence, study or reward relationship. No generated history.
CREATE TABLE routine_definitions (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK(json_type(payload,'$.title') IS 'text'),
 CHECK(json_type(payload,'$.schedule') IS 'object'),
 CHECK(json_type(payload,'$.starts_on') IS 'text'),
 CHECK(json_type(payload,'$.paused') IS 'true' OR json_type(payload,'$.paused') IS 'false')
) STRICT;

-- A scheduled date has a single slot. A flexible week has one slot per
-- planned activity. Undo and retry reuse the original occurrence identity.
CREATE TABLE routine_occurrences (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 routine_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.routine_id')) STORED NOT NULL REFERENCES routine_definitions(id),
 period_start TEXT GENERATED ALWAYS AS(json_extract(payload,'$.period_start')) STORED NOT NULL CHECK(length(period_start)=10 AND date(period_start,'+0 days') IS period_start),
 slot INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.slot')) STORED NOT NULL CHECK(slot BETWEEN 1 AND 21),
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK(json_type(payload,'$.slot') IS 'integer'),
 CHECK(json_extract(payload,'$.status') IS 'open'
    OR json_extract(payload,'$.status') IS 'done'
    OR json_extract(payload,'$.status') IS 'skipped'),
 CHECK(json_type(payload,'$.recorded_on') IS 'text'),
 CHECK(json_type(payload,'$.title') IS 'text'),
 CHECK(json_type(payload,'$.schedule') IS 'object'),
 UNIQUE(routine_id,period_start,slot)
) STRICT;

CREATE TRIGGER routine_definition_identity BEFORE UPDATE ON routine_definitions
WHEN NEW.id IS NOT OLD.id OR NEW.revision != OLD.revision+1
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
BEGIN SELECT RAISE(ABORT,'invalid routine revision or identity'); END;

CREATE TRIGGER routine_occurrence_identity BEFORE UPDATE ON routine_occurrences
WHEN NEW.id IS NOT OLD.id OR NEW.revision != OLD.revision+1
 OR NEW.routine_id IS NOT OLD.routine_id
 OR NEW.period_start IS NOT OLD.period_start OR NEW.slot IS NOT OLD.slot
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
BEGIN SELECT RAISE(ABORT,'invalid occurrence revision or identity'); END;
