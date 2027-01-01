mod reviews;

pub use reviews::{
    review, review_audio, review_days, save_review, AudioChange, AudioFormat, Review,
};

use crate::study::{Data, Result};
use chrono::{Local, NaiveDate};
use flate2::{read::MultiGzDecoder, write::GzEncoder, Compression};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::{
    collections::BTreeSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

#[cfg(test)]
use std::io::Cursor;

const LIMIT: usize = 512 * 1024 * 1024;
pub const DB_NAME: &str = "horas.sqlite3";
pub const WORK_DB_NAME: &str = "trabalho.sqlite3";
// Aumente a cada campo novo no estado salvo. Uma versão anterior do app descartaria o que não conhece.
const DB_VERSION: i32 = 4;

fn io_error(error: std::io::Error) -> String {
    format!("Falha ao acessar os arquivos do Horas: {error}")
}

fn db_error(error: rusqlite::Error) -> String {
    format!("Falha no banco de dados: {error}")
}

pub fn open(path: &Path) -> Result<Data> {
    fs::create_dir_all(path.parent().unwrap()).map_err(io_error)?;
    let connection = Connection::open(path).map_err(db_error)?;
    let mut version: i32 = connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(db_error)?;
    match version {
        0 => {
            connection
                .execute_batch(include_str!("../migrations/001.sql"))
                .map_err(db_error)?;
            version = 1;
        }
        _ => check_version(version)?,
    }
    if version == 1 {
        connection
            .execute_batch(include_str!("../migrations/002.sql"))
            .map_err(db_error)?;
        version = 2;
    }
    if version == 2 {
        connection
            .execute_batch(include_str!("../migrations/003.sql"))
            .map_err(db_error)?;
        version = 3;
    }
    if version == 3 {
        connection
            .execute_batch(include_str!("../migrations/004.sql"))
            .map_err(db_error)?;
    }
    drop(connection);
    read(path)
}

fn check_version(version: i32) -> Result<()> {
    match version {
        1..=DB_VERSION => Ok(()),
        _ if version > DB_VERSION => {
            Err("Os dados foram gravados por uma versão mais nova do Horas. Atualize o app.".into())
        }
        _ => Err("Banco inválido ou versão incompatível.".into()),
    }
}

fn read(path: &Path) -> Result<Data> {
    inspect(path).map(|(data, _, _)| data)
}

fn inspect(path: &Path) -> Result<(Data, i32, BTreeSet<NaiveDate>)> {
    let connection = open_readonly(path)?;
    let version: i32 = connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(db_error)?;
    check_version(version)?;
    let json: String = connection
        .query_row("SELECT data FROM app_state WHERE id=1", [], |row| {
            row.get(0)
        })
        .map_err(db_error)?;
    let data: Data = serde_json::from_str(&json).map_err(|_| "Dados do Horas inválidos.")?;
    data.validate()?;
    let days = if version >= 2 {
        reviews::validate_reviews(&connection)?
    } else {
        BTreeSet::new()
    };
    Ok((data, version, days))
}

fn open_readonly(path: &Path) -> Result<Connection> {
    let connection =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(db_error)?;
    connection
        .execute_batch("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;")
        .map_err(db_error)?;
    let quick_check: String = connection
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .map_err(db_error)?;
    if quick_check != "ok" {
        return Err("Banco inválido ou versão incompatível.".into());
    }
    Ok(connection)
}

fn require_current(connection: &Connection) -> Result<()> {
    let version: i32 = connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(db_error)?;
    if version != DB_VERSION {
        return Err("O banco precisa ser aberto antes de acessar as revisões.".into());
    }
    Ok(())
}

pub fn save(path: &Path, data: &Data) -> Result<()> {
    let json = serde_json::to_string(data).map_err(|error| error.to_string())?;
    let mut connection = Connection::open(path).map_err(db_error)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    let updated = transaction
        .execute("UPDATE app_state SET data=?1 WHERE id=1", [&json])
        .map_err(db_error)?;
    if updated != 1 {
        return Err("Banco inválido ou versão incompatível.".into());
    }
    transaction.commit().map_err(db_error)?;
    Ok(())
}

pub fn backup(study: &Path, work: &Path, directory: &Path) -> Result<PathBuf> {
    read(study)?;
    let work = work.exists().then_some(work);
    work.map(read).transpose()?;
    fs::create_dir_all(directory).map_err(io_error)?;
    let dest = directory.join(format!(
        "horas-{}.tar.gz",
        Local::now().format("%Y%m%d-%H%M%S-%f")
    ));
    let mut temp = NamedTempFile::new_in(directory).map_err(io_error)?;
    let gzip = GzEncoder::new(temp.as_file_mut(), Compression::default());
    let mut archive = tar::Builder::new(gzip);
    archive
        .append_path_with_name(study, DB_NAME)
        .map_err(io_error)?;
    if let Some(work) = work {
        archive
            .append_path_with_name(work, WORK_DB_NAME)
            .map_err(io_error)?;
    }
    archive
        .into_inner()
        .map_err(io_error)?
        .finish()
        .map_err(io_error)?
        .sync_all()
        .map_err(io_error)?;
    let file = temp.reopen().map_err(io_error)?;
    extract_backup(file)?;
    temp.persist_noclobber(&dest)
        .map_err(|error| io_error(error.error))?;
    Ok(dest)
}

#[cfg(test)]
fn imported(bytes: Vec<u8>) -> Result<Data> {
    if bytes.len() > LIMIT {
        return Err("Backup acima do limite expandido de 512 MiB.".into());
    }
    Ok(extract_backup(Cursor::new(bytes))?.0.data)
}

type Restored = (Data, BTreeSet<NaiveDate>);

pub fn restore(
    study: &Path,
    work: &Path,
    backups: &Path,
    input: impl Read,
) -> Result<(Restored, Option<Restored>)> {
    let (new_study, new_work) = extract_backup(input)?;

    open(study)?;
    open(work)?;
    backup(study, work, backups)?;
    let mut destination = Connection::open(study).map_err(db_error)?;
    let work = work.to_str().ok_or("Pasta de dados inválida.")?;
    destination
        .execute("ATTACH DATABASE ?1 AS trabalho", [work])
        .map_err(db_error)?;
    // Uma transação só, para não restaurar um espaço e deixar o outro para trás.
    let transaction = destination
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    new_study.replace(&transaction, "main")?;
    if let Some(new_work) = &new_work {
        new_work.replace(&transaction, "trabalho")?;
    }
    transaction.commit().map_err(db_error)?;
    Ok((
        (new_study.data, new_study.days),
        new_work.map(|work| (work.data, work.days)),
    ))
}

struct ExtractedBackup {
    file: NamedTempFile,
    data: Data,
    days: BTreeSet<NaiveDate>,
    version: i32,
}

impl ExtractedBackup {
    fn replace(&self, transaction: &rusqlite::Transaction<'_>, schema: &str) -> Result<()> {
        let json = serde_json::to_string(&self.data).map_err(|error| error.to_string())?;
        let updated = transaction
            .execute(
                &format!("UPDATE {schema}.app_state SET data=?1 WHERE id=1"),
                [&json],
            )
            .map_err(db_error)?;
        if updated != 1 {
            return Err("Banco inválido ou versão incompatível.".into());
        }
        transaction
            .execute(&format!("DELETE FROM {schema}.study_reviews"), [])
            .map_err(db_error)?;
        if self.version >= 2 {
            let source = open_readonly(self.file.path())?;
            reviews::copy_reviews(&source, transaction, schema, &self.days)?;
        }
        Ok(())
    }
}

/// Lê o estudo e, nos backups que já têm os dois espaços, o Trabalho.
fn extract_backup(input: impl Read) -> Result<(ExtractedBackup, Option<ExtractedBackup>)> {
    let mut gzip = MultiGzDecoder::new(input);
    let mut files = Vec::new();
    let mut expanded = 0u64;
    {
        let mut archive = tar::Archive::new(&mut gzip);
        for entry in archive.entries().map_err(io_error)? {
            let mut entry = entry.map_err(io_error)?;
            let expected = match files.len() {
                0 => DB_NAME,
                1 => WORK_DB_NAME,
                _ => return Err("O backup contém arquivos extras.".into()),
            };
            expanded = expanded.saturating_add(entry.size());
            if entry.path().map_err(io_error)?.as_ref() != Path::new(expected)
                || !entry.header().entry_type().is_file()
                || expanded > LIMIT as u64
                || entry.pax_extensions().map_err(io_error)?.is_some()
            {
                return Err("O backup deve conter apenas os bancos do Horas.".into());
            }
            let size = entry.size();
            let mut temp = NamedTempFile::new().map_err(io_error)?;
            std::io::copy(&mut entry, &mut temp).map_err(io_error)?;
            if temp.as_file().metadata().map_err(io_error)?.len() != size {
                return Err("O banco do backup está incompleto.".into());
            }
            files.push(temp);
        }
    }

    // Alcance o fim para que o decodificador confira o CRC do gzip.
    let mut tail = [0; 8192];
    loop {
        let len = gzip.read(&mut tail).map_err(io_error)?;
        if len == 0 {
            break;
        }
        expanded = expanded.saturating_add(len as u64);
        if expanded > LIMIT as u64 || tail[..len].iter().any(|byte| *byte != 0) {
            return Err("O backup excede o limite ou contém dados extras.".into());
        }
    }
    let mut databases = files.into_iter().map(|file| {
        let (data, version, days) = inspect(file.path())?;
        Ok::<_, String>(ExtractedBackup {
            file,
            data,
            days,
            version,
        })
    });
    let study = databases.next().ok_or("O backup está vazio.")??;
    Ok((study, databases.next().transpose()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::study::Action;

    #[test]
    fn migrates_v1_and_keeps_legacy_data() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        let connection = Connection::open(&db).unwrap();
        connection
            .execute_batch(include_str!("../migrations/001.sql"))
            .unwrap();
        drop(connection);
        let mut legacy_data = Data::default();
        legacy_data
            .apply(
                Action::Subject {
                    name: "Estudo legado".into(),
                },
                Local::now(),
                None,
            )
            .unwrap();
        save(&db, &legacy_data).unwrap();

        let data = open(&db).unwrap();
        assert_eq!(
            serde_json::to_value(data).unwrap(),
            serde_json::to_value(legacy_data).unwrap()
        );
        assert!(review_days(&db).unwrap().is_empty());
        let connection = Connection::open(&db).unwrap();
        let version: i32 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, DB_VERSION);
    }

    #[test]
    fn migrates_v2_with_reviews_and_refuses_a_newer_database() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        let connection = Connection::open(&db).unwrap();
        connection
            .execute_batch(include_str!("../migrations/001.sql"))
            .unwrap();
        connection
            .execute_batch(include_str!("../migrations/002.sql"))
            .unwrap();
        connection
            .execute(
                "INSERT INTO study_reviews(day,note,next_step) VALUES ('2026-12-11','Resumo','')",
                [],
            )
            .unwrap();
        let archive = backup(
            &db,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("backups"),
        )
        .unwrap();

        open(&db).unwrap();
        let day = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
        assert_eq!(review(&db, day).unwrap().note, "Resumo");
        let ((_, days), _) = restore(
            &db,
            &temp.path().join("novo-trabalho.sqlite3"),
            &temp.path().join("before"),
            fs::File::open(archive).unwrap(),
        )
        .unwrap();
        assert_eq!(days, BTreeSet::from([day]));

        connection
            .pragma_update(None, "user_version", DB_VERSION + 1)
            .unwrap();
        drop(connection);
        let before = fs::read(&db).unwrap();
        assert!(open(&db).unwrap_err().contains("mais nova"));
        assert_eq!(fs::read(&db).unwrap(), before);
    }

    #[test]
    fn saves_text_and_audio_and_removes_only_audio() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        open(&db).unwrap();
        let day = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
        let audio = b"OggS\0recording";
        let saved = save_review(
            &db,
            day,
            "Fechei os exercícios",
            "Rever o último tópico",
            AudioChange::Replace(audio),
        )
        .unwrap();
        assert_eq!(saved.audio, Some(AudioFormat::Ogg));
        assert_eq!(review_audio(&db, day).unwrap(), Some(audio.to_vec()));
        assert_eq!(review_days(&db).unwrap(), BTreeSet::from([day]));

        let saved = save_review(
            &db,
            day,
            "Fechei os exercícios",
            "Rever o último tópico",
            AudioChange::Remove,
        )
        .unwrap();
        assert_eq!(saved.audio, None);
        assert_eq!(saved.note, "Fechei os exercícios");
        assert_eq!(review_audio(&db, day).unwrap(), None);
    }

    #[test]
    fn backup_round_trip_restores_sessions_and_reviews() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        let mut data = open(&db).unwrap();
        data.apply(
            Action::Subject {
                name: "Lógica d'Álgebra".into(),
            },
            Local::now(),
            None,
        )
        .unwrap();
        save(&db, &data).unwrap();
        let day = Local::now().date_naive();
        save_review(
            &db,
            day,
            "Resumo",
            "Continuar amanhã",
            AudioChange::Replace(b"RIFF\0\0\0\0WAVEaudio"),
        )
        .unwrap();
        let archive = backup(
            &db,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("backups"),
        )
        .unwrap();
        let destination = temp.path().join("restored.sqlite3");
        open(&destination).unwrap();
        save_review(
            &destination,
            day,
            "Antes da restauração",
            "",
            AudioChange::Keep,
        )
        .unwrap();
        let file = fs::File::open(archive).unwrap();
        let ((restored, days), _) = restore(
            &destination,
            &temp.path().join("novo-trabalho.sqlite3"),
            &temp.path().join("before"),
            file,
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(restored).unwrap(),
            serde_json::to_value(data).unwrap()
        );
        assert_eq!(days, BTreeSet::from([day]));
        assert_eq!(review(&destination, day).unwrap().note, "Resumo");
        assert_eq!(
            review_audio(&destination, day).unwrap().unwrap(),
            b"RIFF\0\0\0\0WAVEaudio"
        );
        assert_eq!(fs::read_dir(temp.path().join("before")).unwrap().count(), 1);
    }

    #[test]
    fn backup_restores_task_order_categories_and_partial_progress() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        let mut data = open(&db).unwrap();
        let now = Local::now();
        let day = now.date_naive();
        for action in [
            serde_json::json!({"type":"category","name":"Rotina"}),
            serde_json::json!({"type":"add_routine","title":"Escovar os dentes","start":day,
                "weekdays":[1,2,3,4,5,6,7],"category":1,"steps":["Manhã",{"name":"Noite","timing":{"time":"22:30","notify":true}}]}),
            serde_json::json!({"type":"task","day":day,"title":"Comprar pasta"}),
            serde_json::json!({"type":"toggle_routine_step","id":2,"day":day,"index":0}),
            serde_json::json!({"type":"reorder_tasks","ids":[3,2],"id":3,"category":1}),
        ] {
            data.apply(serde_json::from_value(action).unwrap(), now, None)
                .unwrap();
        }
        save(&db, &data).unwrap();
        let archive = backup(
            &db,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("backups"),
        )
        .unwrap();
        let destination = temp.path().join("restored.sqlite3");
        open(&destination).unwrap();
        restore(
            &destination,
            &temp.path().join("novo-trabalho.sqlite3"),
            &temp.path().join("before"),
            fs::File::open(archive).unwrap(),
        )
        .unwrap();
        let restored = serde_json::to_value(open(&destination).unwrap()).unwrap();
        assert_eq!(restored, serde_json::to_value(data).unwrap());
        assert_eq!(restored["task_order"], serde_json::json!([3, 2]));
        assert_eq!(restored["tasks"][0]["category"], 1);
        assert_eq!(
            restored["routines"][0]["checked"][day.to_string()],
            serde_json::json!([0])
        );
    }

    #[test]
    fn restores_v1_backup_without_overwriting_with_stale_reviews() {
        let temp = tempfile::tempdir().unwrap();
        let legacy = temp.path().join("legacy.sqlite3");
        let connection = Connection::open(&legacy).unwrap();
        connection
            .execute_batch(include_str!("../migrations/001.sql"))
            .unwrap();
        drop(connection);
        let mut legacy_data = Data::default();
        legacy_data
            .apply(
                Action::Subject {
                    name: "Importado v1".into(),
                },
                Local::now(),
                None,
            )
            .unwrap();
        save(&legacy, &legacy_data).unwrap();
        let archive = backup(
            &legacy,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("legacy-backups"),
        )
        .unwrap();

        let destination = temp.path().join("current.sqlite3");
        open(&destination).unwrap();
        let day = Local::now().date_naive();
        save_review(&destination, day, "Atual", "", AudioChange::Keep).unwrap();
        let file = fs::File::open(archive).unwrap();
        let ((restored, days), _) = restore(
            &destination,
            &temp.path().join("novo-trabalho.sqlite3"),
            &temp.path().join("before-v1"),
            file,
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(restored).unwrap(),
            serde_json::to_value(legacy_data).unwrap()
        );
        assert!(days.is_empty());
        assert!(review(&destination, day).unwrap().is_empty());
        assert_eq!(
            fs::read_dir(temp.path().join("before-v1")).unwrap().count(),
            1
        );
    }

    #[test]
    fn rejects_invalid_text_audio_and_dates() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        open(&db).unwrap();
        let day = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
        assert!(save_review(&db, day, &"x".repeat(8001), "", AudioChange::Keep).is_err());
        assert!(save_review(&db, day, "", &"x".repeat(161), AudioChange::Keep).is_err());
        assert!(save_review(&db, day, "", "", AudioChange::Replace(b"not audio")).is_err());
        let mut oversized_audio = b"OggS".to_vec();
        oversized_audio.resize(8 * 1024 * 1024 + 1, 0);
        assert!(save_review(&db, day, "", "", AudioChange::Replace(&oversized_audio)).is_err());
        assert!(save_review(
            &db,
            NaiveDate::from_ymd_opt(1899, 12, 31).unwrap(),
            "",
            "",
            AudioChange::Keep
        )
        .is_err());
    }

    #[test]
    fn rejects_invalid_audio_in_an_imported_backup() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        open(&db).unwrap();
        let day = Local::now().date_naive().to_string();
        let connection = Connection::open(&db).unwrap();
        connection
            .execute(
                "INSERT INTO study_reviews(day,note,next_step,audio_format,audio)
                 VALUES (?1,'Resumo','', 'ogg', ?2)",
                rusqlite::params![day, b"not an ogg file".as_slice()],
            )
            .unwrap();
        assert!(backup(
            &db,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("backups")
        )
        .is_err());

        let gzip = GzEncoder::new(Vec::new(), Compression::default());
        let mut archive = tar::Builder::new(gzip);
        archive.append_path_with_name(&db, DB_NAME).unwrap();
        let bytes = archive.into_inner().unwrap().finish().unwrap();
        assert!(imported(bytes.clone()).is_err());
        let missing = temp.path().join("not-created.sqlite3");
        let backup_dir = temp.path().join("not-created-backups");
        assert!(restore(
            &missing,
            &temp.path().join("novo-trabalho.sqlite3"),
            &backup_dir,
            Cursor::new(bytes)
        )
        .is_err());
        assert!(!missing.exists());
        assert!(!backup_dir.exists());
    }

    #[test]
    fn exports_and_restores_a_verified_snapshot() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join(DB_NAME);
        let mut data = open(&db).unwrap();
        data.apply(
            Action::Subject {
                name: "Lógica d'Álgebra".into(),
            },
            Local::now(),
            None,
        )
        .unwrap();
        save(&db, &data).unwrap();
        let archive = backup(
            &db,
            &temp.path().join(WORK_DB_NAME),
            &temp.path().join("backups"),
        )
        .unwrap();
        let bytes = fs::read(archive).unwrap();
        save(&db, &Data::default()).unwrap();
        assert!(imported(bytes[..bytes.len() - 5].to_vec()).is_err());
        assert!(imported(b"arquivo incorreto".to_vec()).is_err());
        assert_eq!(
            serde_json::to_value(read(&db).unwrap()).unwrap(),
            serde_json::to_value(Data::default()).unwrap()
        );
        let restored = imported(bytes).unwrap();
        save(&db, &restored).unwrap();
        assert_eq!(
            serde_json::to_value(read(&db).unwrap()).unwrap(),
            serde_json::to_value(data).unwrap()
        );
    }
}
