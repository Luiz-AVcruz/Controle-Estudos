BEGIN IMMEDIATE;
CREATE TABLE study_reviews (
    day TEXT PRIMARY KEY NOT NULL,
    note TEXT NOT NULL CHECK (length(note) <= 8000),
    next_step TEXT NOT NULL CHECK (length(next_step) <= 160),
    audio_format TEXT,
    audio BLOB,
    CHECK ((audio_format IS NULL) = (audio IS NULL)),
    CHECK (audio_format IS NULL OR audio_format IN ('webm', 'ogg', 'm4a', 'wav', 'mp3')),
    CHECK (audio IS NULL OR length(audio) <= 8388608)
);
PRAGMA user_version = 2;
COMMIT;
