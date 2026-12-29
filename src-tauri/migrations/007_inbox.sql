-- Captures are ordinary Work records. Their only destinations are objectives.
CREATE TABLE captures (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 linked_objective_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.linked_objective_id')) STORED REFERENCES objectives(id),
 promoted_objective_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.promoted_objective_id')) STORED UNIQUE REFERENCES objectives(id),
 create_command_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.create_command_id')) STORED NOT NULL UNIQUE REFERENCES capture_commands(id) DEFERRABLE INITIALLY DEFERRED,
 promotion_command_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.promotion_command_id')) STORED UNIQUE REFERENCES capture_commands(id) DEFERRABLE INITIALLY DEFERRED,
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK(json_type(payload,'$.original_text') IS 'text'),
 CHECK(json_type(payload,'$.text') IS 'text'),
 CHECK(json_type(payload,'$.completed') IS 'true' OR json_type(payload,'$.completed') IS 'false'),
 CHECK(json_type(payload,'$.archived') IS 'true' OR json_type(payload,'$.archived') IS 'false'),
 CHECK(linked_objective_id IS NULL OR promoted_objective_id IS NULL),
 CHECK((promotion_command_id IS NULL)=(promoted_objective_id IS NULL)),
 CHECK(promotion_command_id IS NOT create_command_id),
 UNIQUE(id,promoted_objective_id)
) STRICT;

CREATE TABLE capture_commands (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 capture_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.capture_id')) STORED NOT NULL REFERENCES captures(id),
 kind TEXT GENERATED ALWAYS AS(json_extract(payload,'$.input.kind')) STORED NOT NULL CHECK(kind IN ('create','promote')),
 objective_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.input.objective_id')) STORED,
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK((kind='promote')=(objective_id IS NOT NULL)),
 UNIQUE(capture_id,kind),
 -- A promotion receipt must name the objective created for its own capture.
 FOREIGN KEY(capture_id,objective_id) REFERENCES captures(id,promoted_objective_id) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TRIGGER capture_preserve_origin BEFORE UPDATE ON captures
WHEN NEW.id IS NOT OLD.id
 OR NEW.revision != OLD.revision+1
 OR NEW.create_command_id IS NOT OLD.create_command_id
 OR (OLD.promotion_command_id IS NOT NULL AND NEW.promotion_command_id IS NOT OLD.promotion_command_id)
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
 OR json_extract(NEW.payload,'$.original_text') IS NOT json_extract(OLD.payload,'$.original_text')
 OR (OLD.promoted_objective_id IS NOT NULL AND NEW.promoted_objective_id IS NOT OLD.promoted_objective_id)
BEGIN SELECT RAISE(ABORT,'capture origin, revision or promotion changed unexpectedly'); END;

CREATE TRIGGER capture_command_immutable BEFORE UPDATE ON capture_commands
BEGIN SELECT RAISE(ABORT,'capture commands are immutable'); END;
