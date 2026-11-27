BEGIN IMMEDIATE;
CREATE TABLE app_state (id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL CHECK(json_valid(data)));
INSERT INTO app_state VALUES (1, '{}');
PRAGMA user_version = 1;
COMMIT;
