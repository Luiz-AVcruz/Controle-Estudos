use crate::study::{Data, Result};
use chrono::Local;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use std::{
    fs,
    io::{Cursor, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tempfile::NamedTempFile;

const LIMIT: usize = 64 * 1024 * 1024;
const DB_NAME: &str = "horas.sqlite3";

fn io_error(error: std::io::Error) -> String {
    format!("Falha ao acessar os arquivos do Horas: {error}")
}

fn sql(path: &Path, query: &str, readonly: bool) -> Result<String> {
    let mut command = Command::new("sqlite3");
    command.args(["-batch", "-bail", "-noheader", "-init", "/dev/null"]);
    if readonly {
        command.arg("-readonly");
    }
    let mut child = command
        .arg(path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Não foi possível executar sqlite3: {error}"))?;
    let write = child.stdin.take().unwrap().write_all(query.as_bytes());
    let output = child.wait_with_output().map_err(io_error)?;
    if !output.status.success() {
        return Err(format!(
            "Falha no banco de dados: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    write.map_err(io_error)?;
    String::from_utf8(output.stdout).map_err(|error| error.to_string())
}

pub fn open(path: &Path) -> Result<Data> {
    fs::create_dir_all(path.parent().unwrap()).map_err(io_error)?;
    if sql(path, "PRAGMA user_version;", false)?.trim() == "0" {
        sql(path, include_str!("../migrations/001.sql"), false)?;
    }
    read(path)
}

fn read(path: &Path) -> Result<Data> {
    let result = sql(path, "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA quick_check; PRAGMA user_version; SELECT data FROM app_state WHERE id=1;", true)?;
    let json = result
        .strip_prefix("ok\n1\n")
        .ok_or("Banco inválido ou versão incompatível.")?;
    let data: Data = serde_json::from_str(json).map_err(|_| "Dados do Horas inválidos.")?;
    data.validate()?;
    Ok(data)
}

pub fn save(path: &Path, data: &Data) -> Result<()> {
    use std::fmt::Write as _;
    let json = serde_json::to_vec(data).map_err(|error| error.to_string())?;
    let mut query = String::from("BEGIN IMMEDIATE; UPDATE app_state SET data=CAST(X'");
    for byte in json {
        write!(query, "{byte:02x}").unwrap();
    }
    query.push_str("' AS TEXT) WHERE id=1; COMMIT;");
    sql(path, &query, false)?;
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
