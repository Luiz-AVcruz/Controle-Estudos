use crate::study::{Data, Result};
use chrono::Local;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::{
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const LIMIT: usize = 64 * 1024 * 1024;
const DB_NAME: &str = "horas.sqlite3";

fn io_error(error: std::io::Error) -> String {
    format!("Falha ao acessar os arquivos do Horas: {error}")
}

fn db_error(error: rusqlite::Error) -> String {
    format!("Falha no banco de dados: {error}")
}

pub fn open(path: &Path) -> Result<Data> {
    fs::create_dir_all(path.parent().unwrap()).map_err(io_error)?;
    let connection = Connection::open(path).map_err(db_error)?;
    let version: i32 = connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(db_error)?;
    match version {
        0 => connection
            .execute_batch(include_str!("../migrations/001.sql"))
            .map_err(db_error)?,
        1 => {}
        _ => return Err("Banco inválido ou versão incompatível.".into()),
    }
    drop(connection);
    read(path)
}

fn read(path: &Path) -> Result<Data> {
    let connection =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(db_error)?;
    connection
        .execute_batch("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;")
        .map_err(db_error)?;
    let quick_check: String = connection
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .map_err(db_error)?;
    let version: i32 = connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(db_error)?;
    if quick_check != "ok" || version != 1 {
        return Err("Banco inválido ou versão incompatível.".into());
    }
    let json: String = connection
        .query_row("SELECT data FROM app_state WHERE id=1", [], |row| {
            row.get(0)
        })
        .map_err(db_error)?;
    let data: Data = serde_json::from_str(&json).map_err(|_| "Dados do Horas inválidos.")?;
    data.validate()?;
    Ok(data)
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

pub fn backup(db: &Path, directory: &Path) -> Result<PathBuf> {
    fs::create_dir_all(directory).map_err(io_error)?;
    let dest = directory.join(format!(
        "horas-{}.tar.gz",
        Local::now().format("%Y%m%d-%H%M%S-%f")
    ));
    let mut temp = NamedTempFile::new_in(directory).map_err(io_error)?;
    let gzip = GzEncoder::new(temp.as_file_mut(), Compression::default());
    let mut archive = tar::Builder::new(gzip);
    archive
        .append_path_with_name(db, DB_NAME)
        .map_err(io_error)?;
    archive
        .into_inner()
        .map_err(io_error)?
        .finish()
        .map_err(io_error)?
        .sync_all()
        .map_err(io_error)?;
    let file = temp.reopen().map_err(io_error)?;
    decode(file)?;
    temp.persist_noclobber(&dest)
        .map_err(|error| io_error(error.error))?;
    Ok(dest)
}

pub fn imported(bytes: Vec<u8>) -> Result<Data> {
    if bytes.len() > LIMIT {
        return Err("Backup acima do limite de 64 MiB.".into());
    }
    decode(Cursor::new(bytes))
}

fn decode(input: impl Read) -> Result<Data> {
    let mut gzip = GzDecoder::new(input);
    let mut archive = tar::Archive::new(&mut gzip);
    let mut entries = archive.entries().map_err(io_error)?;
    let mut entry = entries
        .next()
        .ok_or("O backup está vazio.")?
        .map_err(io_error)?;
    if entry.path().map_err(io_error)?.as_ref() != Path::new(DB_NAME)
        || !entry.header().entry_type().is_file()
        || entry.size() > LIMIT as u64
        || entry.pax_extensions().map_err(io_error)?.is_some()
    {
        return Err("O backup deve conter apenas o banco do Horas.".into());
    }
    let mut temp = NamedTempFile::new().map_err(io_error)?;
    std::io::copy(&mut entry, &mut temp).map_err(io_error)?;
    if entries.next().is_some() {
        return Err("O backup contém arquivos extras.".into());
    }
    // O decoder só verifica o CRC ao alcançar o fim do gzip.
    let mut tail = [0; 8192];
    let mut trailing = 0;
    loop {
        let len = gzip.read(&mut tail).map_err(io_error)?;
        if len == 0 {
            break;
        }
        trailing += len;
        if trailing > LIMIT || tail[..len].iter().any(|byte| *byte != 0) {
            return Err("O backup contém dados extras.".into());
        }
    }
    read(temp.path())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::study::Action;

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
        let archive = backup(&db, &temp.path().join("backups")).unwrap();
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
