use super::*;
use chrono::NaiveDate;
use rusqlite::Connection;
use serde_json::json;
use std::{fs, path::Path};
use tempfile::tempdir;

fn date(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
}

fn database(path: &Path, version: i64, rows: &[(&str, &str, i64, serde_json::Value)]) {
    let connection = Connection::open(path).unwrap();
    connection
        .execute_batch(
            "CREATE TABLE registros (
                id TEXT PRIMARY KEY, tipo TEXT NOT NULL, versao INTEGER NOT NULL,
                conteudo TEXT NOT NULL
            );",
        )
        .unwrap();
    connection
        .pragma_update(None, "user_version", version)
        .unwrap();
    for (id, kind, revision, content) in rows {
        connection
            .execute(
                "INSERT INTO registros (id, tipo, versao, conteudo) VALUES (?1, ?2, ?3, ?4)",
                (id, kind, revision, content.to_string()),
            )
            .unwrap();
    }
}

fn schedule_rows() -> Vec<(&'static str, &'static str, i64, serde_json::Value)> {
    vec![
        (
            "aulas-weekly",
            "aulas",
            3,
            json!({"professor":"Professora Ana","data":"2026-06-01","saldo_aulas":4,"precisao":"confirmado","origens":[],"contexto":"teste"}),
        ),
        (
            "agenda-weekly",
            "agenda_aulas",
            2,
            json!({"aulas":"aulas-weekly","inicio":"2026-06-01","dias_semana":[0],"pausas":[{"inicio":"2026-06-15","fim":"2026-06-15"}],"origens":[]}),
        ),
        (
            "aulas-biweekly",
            "aulas",
            1,
            json!({"professor":"Professor Beto","data":"2026-06-01","saldo_aulas":4,"precisao":"confirmado","origens":[],"contexto":"teste"}),
        ),
        (
            "agenda-biweekly",
            "agenda_aulas",
            1,
            json!({"aulas":"aulas-biweekly","inicio":"2026-06-01","dias_semana":[0],"pausas":[{"inicio":"2026-06-15","fim":"2026-06-15"}],"regras":[{"inicio":"2026-06-01","dias_semana":[0],"intervalo":2}],"origens":[]}),
        ),
        (
            "sessao-realizada",
            "sessao_aula",
            2,
            json!({"aulas":"aulas-weekly","data":"2026-06-08","data_original":"2026-06-08","estado":"realizada","extra":false,"origens":[]}),
        ),
        (
            "sessao-remarcada",
            "sessao_aula",
            4,
            json!({"aulas":"aulas-weekly","data":"2026-06-23","data_original":"2026-06-22","estado":"prevista","extra":false,"origens":[]}),
        ),
        (
            "sessao-cancelada",
            "sessao_aula",
            1,
            json!({"aulas":"aulas-weekly","data":"2026-06-29","data_original":"2026-06-29","estado":"nao_aconteceu","extra":false,"origens":[]}),
        ),
        (
            "sessao-extra",
            "sessao_aula",
            1,
            json!({"aulas":"aulas-weekly","data":"2026-06-17","data_original":"2026-06-17","estado":"realizada","extra":true,"origens":[]}),
        ),
        (
            "servico-massagem",
            "servico",
            7,
            json!({"descricao":"Massagem","unidade":"sessao","tarifa_centavos":10000,"origens":[]}),
        ),
        (
            "sessao-massagem",
            "sessao_servico",
            5,
            json!({"servico":"servico-massagem","data":"2026-06-12","estado":"realizada","unidade":"sessao","tarifa_centavos":10000,"origens":[]}),
        ),
        (
            "sessao-massagem-cancelada",
            "sessao_servico",
            1,
            json!({"servico":"servico-massagem","data":"2026-06-19","estado":"nao_aconteceu","unidade":"sessao","tarifa_centavos":10000,"origens":[]}),
        ),
    ]
}

#[test]
fn services_preserve_ids_and_events_follow_selection_and_half_open_window() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("synthetic.sqlite");
    database(&path, 1, &schedule_rows());

    let services = services(&path).unwrap();
    assert!(services
        .iter()
        .any(|service| service.id == "aulas-weekly" && service.name == "Professora Ana"));
    assert!(services
        .iter()
        .any(|service| service.id == "aulas-biweekly" && service.name == "Professor Beto"));
    assert!(services
        .iter()
        .any(|service| service.id == "servico-massagem" && service.name == "Massagem"));

    let result = events(
        &path,
        &["aulas-weekly".into(), "servico-massagem".into()],
        date("2026-06-01"),
        date("2026-07-01"),
    )
    .unwrap();
    let named = |name: &str| {
        result
            .iter()
            .filter(|event| event.name == name)
            .collect::<Vec<_>>()
    };
    let ana = named("Professora Ana");
    assert_eq!(
        ana.iter()
            .map(|event| (event.day, event.done))
            .collect::<Vec<_>>(),
        vec![
            (date("2026-06-01"), false),
            (date("2026-06-08"), true),
            (date("2026-06-17"), true),
            (date("2026-06-23"), false),
            (date("2026-06-29"), false),
        ]
    );
    assert!(ana
        .iter()
        .all(|event| event.missed == (event.day == date("2026-06-29"))));
    assert!(named("Professor Beto").is_empty());
    let massage = named("Massagem");
    assert_eq!(massage.len(), 1);
    assert_eq!(
        (massage[0].day, massage[0].done),
        (date("2026-06-12"), true)
    );

    let end_excluded = events(
        &path,
        &["aulas-weekly".into()],
        date("2026-06-28"),
        date("2026-06-29"),
    )
    .unwrap();
    assert!(end_excluded.is_empty());
}

#[test]
fn biweekly_schedule_respects_pause_and_unselected_ids() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("synthetic.sqlite");
    database(&path, 1, &schedule_rows());

    let events = events(
        &path,
        &["aulas-biweekly".into()],
        date("2026-06-01"),
        date("2026-07-01"),
    )
    .unwrap();
    assert_eq!(
        events.iter().map(|event| event.day).collect::<Vec<_>>(),
        vec![date("2026-06-01"), date("2026-06-29")]
    );
}

#[test]
fn absent_or_unsupported_database_is_not_created_or_modified() {
    let directory = tempdir().unwrap();
    let absent = directory.path().join("missing.sqlite");
    assert!(services(&absent).is_err());
    assert!(!absent.exists());
    assert!(events(
        &absent,
        &["aulas-weekly".into()],
        date("2026-06-01"),
        date("2026-07-01")
    )
    .is_err());
    assert!(!absent.exists());

    let legacy = directory.path().join("legacy.sqlite");
    let connection = Connection::open(&legacy).unwrap();
    connection
        .execute_batch("CREATE TABLE obsolete (value TEXT);")
        .unwrap();
    connection.pragma_update(None, "user_version", 1).unwrap();
    drop(connection);
    let before = fs::read(&legacy).unwrap();
    assert!(services(&legacy).is_err());
    assert!(events(
        &legacy,
        &["aulas-weekly".into()],
        date("2026-06-01"),
        date("2026-07-01")
    )
    .is_err());
    assert_eq!(fs::read(&legacy).unwrap(), before);
}

#[test]
fn rescheduled_lesson_moves_between_months_without_leaving_a_prediction() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("calendar.sqlite");
    assert!(events(&path, &[], date("2026-06-01"), date("2026-07-01"))
        .unwrap()
        .is_empty());
    assert!(!path.exists());
    let mut rows = schedule_rows();
    rows.push((
        "moved",
        "sessao_aula",
        1,
        json!({
            "aulas":"aulas-weekly","data_original":"2026-06-01",
            "data":"2026-07-02","estado":"prevista","extra":false
        }),
    ));
    database(&path, 1, &rows);
    let selected = ["aulas-weekly".into()];
    let before = fs::read(&path).unwrap();
    assert!(
        events(&path, &selected, date("2026-06-01"), date("2026-06-02"))
            .unwrap()
            .is_empty()
    );
    let moved = events(&path, &selected, date("2026-07-01"), date("2026-07-03")).unwrap();
    assert_eq!(moved.len(), 1);
    assert_eq!(moved[0].day, date("2026-07-02"));
    assert!(!moved[0].done);
    assert_eq!(before, fs::read(path).unwrap());
}
