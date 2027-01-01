use super::db_error;
use crate::schedule::validate_day;
use crate::study::Result;
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

const MAX_NOTE: usize = 8_000;
const MAX_NEXT_STEP: usize = 160;
const MAX_AUDIO: usize = 8 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioFormat {
    Webm,
    Ogg,
    M4a,
    Wav,
    Mp3,
}

impl AudioFormat {
    pub(crate) fn extension(self) -> &'static str {
        match self {
            Self::Webm => "webm",
            Self::Ogg => "ogg",
            Self::M4a => "m4a",
            Self::Wav => "wav",
            Self::Mp3 => "mp3",
        }
    }

    fn parse(value: &str) -> Result<Self> {
        match value {
            "webm" => Ok(Self::Webm),
            "ogg" => Ok(Self::Ogg),
            "m4a" => Ok(Self::M4a),
            "wav" => Ok(Self::Wav),
            "mp3" => Ok(Self::Mp3),
            _ => Err("Formato de áudio inválido.".into()),
        }
    }

    fn detect(bytes: &[u8]) -> Result<Self> {
        let format = if bytes.len() > 4 && bytes.starts_with(b"\x1A\x45\xDF\xA3") {
            Self::Webm
        } else if bytes.len() > 4 && bytes.starts_with(b"OggS") {
            Self::Ogg
        } else if bytes.len() >= 12 && bytes.get(4..8) == Some(b"ftyp") {
            Self::M4a
        } else if bytes.len() >= 12
            && bytes.starts_with(b"RIFF")
            && bytes.get(8..12) == Some(b"WAVE")
        {
            Self::Wav
        } else if (bytes.starts_with(b"ID3") && bytes.len() >= 10)
            || (bytes.len() >= 4 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0)
        {
            Self::Mp3
        } else {
            return Err("O arquivo não parece conter áudio em um formato aceito.".into());
        };
        Ok(format)
    }
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct Review {
    pub note: String,
    pub next_step: String,
    pub audio: Option<AudioFormat>,
}

impl Review {
    pub fn is_empty(&self) -> bool {
        self.note.trim().is_empty() && self.next_step.trim().is_empty() && self.audio.is_none()
    }
}

#[derive(Clone, Copy)]
pub enum AudioChange<'a> {
    Keep,
    Remove,
    Replace(&'a [u8]),
}

pub fn review_days(path: &std::path::Path) -> Result<BTreeSet<NaiveDate>> {
    let connection = super::open_readonly(path)?;
    super::require_current(&connection)?;
    validate_reviews(&connection)
}

pub fn review(path: &std::path::Path, day: NaiveDate) -> Result<Review> {
    validate_day(day)?;
    let connection = super::open_readonly(path)?;
    super::require_current(&connection)?;
    read_review(&connection, day)
}

pub fn review_audio(path: &std::path::Path, day: NaiveDate) -> Result<Option<Vec<u8>>> {
    validate_day(day)?;
    let connection = super::open_readonly(path)?;
    super::require_current(&connection)?;
    read_audio(&connection, day)
}

pub fn save_review(
    path: &std::path::Path,
    day: NaiveDate,
    note: &str,
    next_step: &str,
    audio: AudioChange<'_>,
) -> Result<Review> {
    validate_day(day)?;
    validate_text(note, next_step)?;
    let replacement = match audio {
        AudioChange::Replace(bytes) => {
            let format = AudioFormat::detect(bytes)?;
            validate_audio(bytes, format)?;
            Some((format, bytes))
        }
        _ => None,
    };

    let mut connection = Connection::open(path).map_err(db_error)?;
    super::require_current(&connection)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    let existing_format = transaction
        .query_row(
            "SELECT audio_format FROM study_reviews WHERE day=?1",
            [day.to_string()],
            |row| row.get::<_, Option<String>>(0),
        )
        .optional()
        .map_err(db_error)?
        .flatten()
        .map(|value| AudioFormat::parse(&value))
        .transpose()?;
    let format = replacement.map(|(format, _)| format).or(match audio {
        AudioChange::Keep => existing_format,
        AudioChange::Remove | AudioChange::Replace(_) => None,
    });
    let result = Review {
        note: note.to_owned(),
        next_step: next_step.to_owned(),
        audio: format,
    };

    if result.is_empty() {
        transaction
            .execute("DELETE FROM study_reviews WHERE day=?1", [day.to_string()])
            .map_err(db_error)?;
    } else {
        let day = day.to_string();
        match audio {
            AudioChange::Keep => {
                transaction
                    .execute(
                        "INSERT INTO study_reviews (day,note,next_step) VALUES (?1,?2,?3)
                         ON CONFLICT(day) DO UPDATE SET note=excluded.note,next_step=excluded.next_step",
                        params![day, note, next_step],
                    )
                    .map_err(db_error)?;
            }
            AudioChange::Remove => {
                transaction
                    .execute(
                        "INSERT INTO study_reviews (day,note,next_step) VALUES (?1,?2,?3)
                         ON CONFLICT(day) DO UPDATE SET note=excluded.note,next_step=excluded.next_step,
                         audio_format=NULL,audio=NULL",
                        params![day, note, next_step],
                    )
                    .map_err(db_error)?;
            }
            AudioChange::Replace(_) => {
                let (format, bytes) = replacement.expect("replacement was validated");
                transaction
                    .execute(
                        "INSERT INTO study_reviews (day,note,next_step,audio_format,audio) VALUES (?1,?2,?3,?4,?5)
                         ON CONFLICT(day) DO UPDATE SET note=excluded.note,next_step=excluded.next_step,
                         audio_format=excluded.audio_format,audio=excluded.audio",
                        params![day, note, next_step, format.extension(), bytes],
                    )
                    .map_err(db_error)?;
            }
        }
    }
    transaction.commit().map_err(db_error)?;
    Ok(result)
}

pub(super) fn validate_reviews(connection: &Connection) -> Result<BTreeSet<NaiveDate>> {
    let mut days = BTreeSet::new();
    let mut statement = connection
        .prepare(
            "SELECT rowid,length(day),length(note),length(next_step),length(audio_format),length(audio)
             FROM study_reviews ORDER BY day",
        )
        .map_err(db_error)?;
    let mut rows = statement.query([]).map_err(db_error)?;
    while let Some(row) = rows.next().map_err(db_error)? {
        let rowid = row.get::<_, i64>(0).map_err(db_error)?;
        let day_len = row.get::<_, i64>(1).map_err(db_error)?;
        let note_len = row.get::<_, i64>(2).map_err(db_error)?;
        let next_len = row.get::<_, i64>(3).map_err(db_error)?;
        let format_len = row.get::<_, Option<i64>>(4).map_err(db_error)?;
        let audio_len = row.get::<_, Option<i64>>(5).map_err(db_error)?;
        if day_len != 10
            || note_len < 0
            || next_len < 0
            || format_len.is_some_and(|n| !(0..=4).contains(&n))
            || audio_len.is_some_and(|n| !(0..=MAX_AUDIO as i64).contains(&n))
            || note_len > MAX_NOTE as i64
            || next_len > MAX_NEXT_STEP as i64
        {
            return Err("Revisão diária acima do limite permitido.".into());
        }
        let (day_text, note, next_step, format): (String, String, String, Option<String>) =
            connection
                .query_row(
                    "SELECT day,note,next_step,audio_format FROM study_reviews
                 WHERE rowid=?1",
                    [rowid],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .map_err(db_error)?;
        let day = parse_day(&day_text)?;
        validate_text(&note, &next_step)?;
        match (format, audio_len) {
            (None, None) => {}
            (Some(value), Some(_)) => {
                let format = AudioFormat::parse(&value)?;
                let bytes: Vec<u8> = connection
                    .query_row(
                        "SELECT audio FROM study_reviews WHERE rowid=?1",
                        [rowid],
                        |row| row.get(0),
                    )
                    .map_err(db_error)?;
                validate_audio(&bytes, format)?;
            }
            _ => return Err("Revisão diária inválida no banco de dados.".into()),
        }
        if !days.insert(day) {
            return Err("Há datas repetidas nas revisões do banco de dados.".into());
        }
    }
    Ok(days)
}

pub(super) fn copy_reviews(
    source: &Connection,
    destination: &rusqlite::Transaction<'_>,
    schema: &str,
    days: &BTreeSet<NaiveDate>,
) -> Result<()> {
    for day in days {
        let (note, next_step, format): (String, String, Option<String>) = source
            .query_row(
                "SELECT note,next_step,audio_format FROM study_reviews WHERE day=?1",
                [day.to_string()],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(db_error)?;
        let audio = source
            .query_row(
                "SELECT audio FROM study_reviews WHERE day=?1",
                [day.to_string()],
                |row| row.get::<_, Option<Vec<u8>>>(0),
            )
            .map_err(db_error)?;
        destination
            .execute(
                &format!("INSERT INTO {schema}.study_reviews (day,note,next_step,audio_format,audio) VALUES (?1,?2,?3,?4,?5)"),
                params![day.to_string(), note, next_step, format, audio],
            )
            .map_err(db_error)?;
    }
    Ok(())
}

pub(super) fn read_review(connection: &Connection, day: NaiveDate) -> Result<Review> {
    let result = connection
        .query_row(
            "SELECT length(note),length(next_step) FROM study_reviews WHERE day=?1",
            [day.to_string()],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((note_len, next_len)) = result else {
        return Ok(Review::default());
    };
    if note_len < 0 || note_len > MAX_NOTE as i64 || next_len < 0 || next_len > MAX_NEXT_STEP as i64
    {
        return Err("Revisão diária acima do limite permitido.".into());
    }
    let (note, next_step): (String, String) = connection
        .query_row(
            "SELECT note,next_step FROM study_reviews WHERE day=?1",
            [day.to_string()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(db_error)?;
    validate_text(&note, &next_step)?;
    let audio = audio_metadata(connection, day)?;
    Ok(Review {
        note,
        next_step,
        audio,
    })
}

fn audio_metadata(connection: &Connection, day: NaiveDate) -> Result<Option<AudioFormat>> {
    let (format_len, length): (Option<i64>, Option<i64>) = connection
        .query_row(
            "SELECT length(audio_format),length(audio) FROM study_reviews WHERE day=?1",
            [day.to_string()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(db_error)?;
    match (format_len, length) {
        (None, None) => Ok(None),
        (Some(format_len), Some(length))
            if (1..=4).contains(&format_len) && (1..=MAX_AUDIO as i64).contains(&length) =>
        {
            let format: String = connection
                .query_row(
                    "SELECT audio_format FROM study_reviews WHERE day=?1",
                    [day.to_string()],
                    |row| row.get(0),
                )
                .map_err(db_error)?;
            Ok(Some(AudioFormat::parse(&format)?))
        }
        _ => Err("Revisão diária inválida no banco de dados.".into()),
    }
}

fn read_audio(connection: &Connection, day: NaiveDate) -> Result<Option<Vec<u8>>> {
    let Some(format) = audio_metadata(connection, day)? else {
        return Ok(None);
    };
    let bytes: Vec<u8> = connection
        .query_row(
            "SELECT audio FROM study_reviews WHERE day=?1",
            [day.to_string()],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    validate_audio(&bytes, format)?;
    Ok(Some(bytes))
}

fn validate_text(note: &str, next_step: &str) -> Result<()> {
    if note.chars().count() > MAX_NOTE {
        return Err("A anotação pode ter até 8.000 caracteres.".into());
    }
    if next_step.chars().count() > MAX_NEXT_STEP {
        return Err("O próximo passo pode ter até 160 caracteres.".into());
    }
    Ok(())
}

fn validate_audio(bytes: &[u8], format: AudioFormat) -> Result<()> {
    if bytes.is_empty() || bytes.len() > MAX_AUDIO || AudioFormat::detect(bytes)? != format {
        return Err("O áudio precisa ter até 8 MiB e um formato válido.".into());
    }
    Ok(())
}

fn parse_day(value: &str) -> Result<NaiveDate> {
    let day = NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| "Data de revisão inválida no banco de dados.")?;
    validate_day(day)?;
    Ok(day)
}
