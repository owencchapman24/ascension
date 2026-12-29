-- The saved action keeps its identity. An optional current step can only
-- point to the saved action belonging to its own objective.
CREATE UNIQUE INDEX flow_action_owner ON actions(objective_id, id);

CREATE TABLE flow_steps (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 objective_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.objective_id')) STORED NOT NULL REFERENCES objectives(id),
 current_action_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.current_action_id')) STORED UNIQUE,
 position INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.position')) STORED,
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 status TEXT GENERATED ALWAYS AS(json_extract(payload,'$.status')) STORED NOT NULL CHECK(status IN ('ready','blocked','done')),
 FOREIGN KEY(objective_id,current_action_id) REFERENCES actions(objective_id,id),
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK((status='blocked' AND json_type(payload,'$.blocked_reason') IS 'text')
    OR (status!='blocked' AND json_type(payload,'$.blocked_reason') IS 'null')),
 CHECK((current_action_id IS NOT NULL AND json_type(payload,'$.position') IS 'null'
          AND json_type(payload,'$.description') IS 'null' AND json_type(payload,'$.stop_condition') IS 'null')
    OR (json_type(payload,'$.current_action_id') IS 'null' AND json_type(payload,'$.position') IS 'integer'
          AND position >= 0 AND json_type(payload,'$.description') IS 'text' AND json_type(payload,'$.stop_condition') IS 'text'))
) STRICT;

-- Rust checks the complete zero-based permutation, so two steps can exchange
-- positions within a transaction without a temporary out-of-range position.
CREATE INDEX flow_queue ON flow_steps(objective_id, position);

CREATE TABLE flow_references (
 id TEXT PRIMARY KEY NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 objective_id TEXT GENERATED ALWAYS AS(json_extract(payload,'$.objective_id')) STORED NOT NULL REFERENCES objectives(id),
 revision INTEGER GENERATED ALWAYS AS(json_extract(payload,'$.revision')) STORED NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
 CHECK(json_extract(payload,'$.id') IS id),
 CHECK(json_type(payload,'$.revision') IS 'integer'),
 CHECK(json_type(payload,'$.label') IS 'text' AND json_type(payload,'$.location') IS 'text')
) STRICT;

CREATE TRIGGER flow_step_identity BEFORE UPDATE ON flow_steps
WHEN NEW.id IS NOT OLD.id OR NEW.revision != OLD.revision+1
 OR NEW.objective_id IS NOT OLD.objective_id
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
BEGIN SELECT RAISE(ABORT,'invalid action step revision or owner'); END;

CREATE TRIGGER flow_reference_identity BEFORE UPDATE ON flow_references
WHEN NEW.id IS NOT OLD.id OR NEW.revision != OLD.revision+1
 OR NEW.objective_id IS NOT OLD.objective_id
 OR json_extract(NEW.payload,'$.created_at') IS NOT json_extract(OLD.payload,'$.created_at')
BEGIN SELECT RAISE(ABORT,'invalid reference revision or owner'); END;
