use super::*;
use rusqlite::Connection;

fn date(value: &str) -> NaiveDate {
    value.parse().unwrap()
}

fn base(rows: &[(&str, &str, u32, Value)]) -> Connection {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE registros(id TEXT, tipo TEXT, versao INTEGER, conteudo TEXT)")
        .unwrap();
    for (id, kind, version, content) in rows {
        db.execute(
            "INSERT INTO registros VALUES (?1,?2,?3,?4)",
            (id, kind, version, content.to_string()),
        )
        .unwrap();
    }
    db
}

fn rows() -> Vec<(&'static str, &'static str, u32, Value)> {
    vec![
        (
            "aulas-ana",
            "aulas",
            3,
            json!({"professor":"Ana","saldo_aulas":4}),
        ),
        (
            "aulas-beto",
            "aulas",
            1,
            json!({"professor":"Beto","saldo_aulas":1}),
        ),
        (
            "agenda-aulas-ana",
            "agenda_aulas",
            2,
            json!({
                "aulas":"aulas-ana","inicio":"2026-06-01","dias_semana":[0],
                "pausas":[{"inicio":"2026-06-22","fim":"2026-06-22"}],
                "regras":[{"inicio":"2026-06-08","dias_semana":[0],"intervalo":1,"valor_centavos":9000}]
            }),
        ),
        (
            "mov",
            "movimento_aulas",
            1,
            json!({"aulas":"aulas-ana","quantidade":8}),
        ),
        (
            "mov-anulado",
            "movimento_aulas",
            1,
            json!({"aulas":"aulas-ana","quantidade":5,"anulado":true}),
        ),
        (
            "sessao-aulas-ana-2026-06-08",
            "sessao_aula",
            2,
            json!({
                "aulas":"aulas-ana","data":"2026-06-09","data_original":"2026-06-08","estado":"realizada","extra":false
            }),
        ),
        (
            "sessao-extra-1",
            "sessao_aula",
            1,
            json!({
                "aulas":"aulas-ana","data":"2026-06-12","data_original":"2026-06-12","estado":"realizada","extra":true,"anulado":true
            }),
        ),
    ]
}

#[test]
fn reads_versions_credits_and_the_identifier_of_each_expected_lesson() {
    let read = read(
        &base(&rows()),
        &["aulas-ana".into()],
        date("2026-06-01"),
        date("2026-07-01"),
    )
    .unwrap();
    assert_eq!(read.teachers.len(), 1);
    assert_eq!(
        (read.teachers[0].version, read.teachers[0].credits),
        (3, 11)
    );
    let agenda = read.teachers[0].agenda.as_ref().unwrap();
    assert_eq!((agenda.since, agenda.interval), (date("2026-06-08"), 1));
    assert_eq!(
        read.items
            .iter()
            .map(|lesson| (lesson.id.as_str(), lesson.version, lesson.state))
            .collect::<Vec<_>>(),
        [
            ("sessao-aulas-ana-2026-06-01", 0, State::Planned),
            ("sessao-aulas-ana-2026-06-08", 2, State::Done),
            ("sessao-aulas-ana-2026-06-15", 0, State::Planned),
            ("sessao-aulas-ana-2026-06-29", 0, State::Planned),
        ]
    );
    assert!(read.recorded.iter().any(|lesson| lesson.removed));
}

fn agenda_change(from: Option<&str>) -> LessonChange {
    LessonChange::Agenda {
        teacher: "aulas-ana".into(),
        teacher_version: 3,
        agenda_version: Some(2),
        from: from.map(date),
        weekdays: vec![1, 3],
        interval: 2,
        pauses: vec![],
    }
}

#[test]
fn agenda_changes_keep_the_expected_price_and_the_original_rule() {
    let schedule: Schedule = serde_json::from_value(rows()[2].3.clone()).unwrap();
    let value = request(&agenda_change(Some("2026-07-01")), Some(&schedule), "")
        .unwrap()
        .unwrap();
    assert_eq!(value["valor_centavos"], 9000);
    assert_eq!(value["vigencia"], "2026-07-01");
    assert_eq!(value["dias_semana"], json!([1, 3]));

    let pauses = request(&agenda_change(None), Some(&schedule), "")
        .unwrap()
        .unwrap();
    assert!(pauses.get("vigencia").is_none());
    assert_eq!(pauses["inicio"], "2026-06-01");
    assert_eq!(pauses["dias_semana"], json!([0]));
    assert!(request(&agenda_change(None), None, "").is_err());
}

#[test]
fn only_a_base_in_the_expected_folder_can_be_changed() {
    assert_eq!(
        root(Path::new("/x/dados/financas.sqlite")),
        Some(Path::new("/x"))
    );
    assert!(root(Path::new("/x/copia/financas.sqlite")).is_none());
    assert!(root(Path::new("/x/dados/outra.sqlite")).is_none());
}
