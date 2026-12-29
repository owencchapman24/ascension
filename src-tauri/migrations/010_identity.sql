-- One optional, private steward per workspace. River Reach and its
-- historical decisions remain independent of the player's appearance.
CREATE TABLE stewards (
 id TEXT PRIMARY KEY NOT NULL,
 singleton INTEGER NOT NULL DEFAULT 1 UNIQUE CHECK(singleton = 1),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK(json_type(payload,'$.name') IS 'text' AND length(json_extract(payload,'$.name')) <= 48),
 CHECK(json_type(payload,'$.title') IS 'text' AND length(json_extract(payload,'$.title')) <= 48),
 CHECK(json_type(payload,'$.emblem') IS 'text' AND json_extract(payload,'$.emblem') IN ('heron','fox','owl')),
 CHECK(json_type(payload,'$.crest') IS 'text' AND json_extract(payload,'$.crest') IN ('beacon','bridge','star')),
 CHECK(json_type(payload,'$.palette') IS 'text' AND json_extract(payload,'$.palette') IN ('tide','clay','pine'))
) STRICT;

CREATE TRIGGER steward_identity BEFORE UPDATE ON stewards
WHEN NEW.id IS NOT OLD.id OR NEW.revision != OLD.revision+1
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
BEGIN SELECT RAISE(ABORT,'invalid steward revision or identity'); END;
