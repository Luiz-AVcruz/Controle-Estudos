use super::*;
use chrono::{Duration, TimeZone};

fn plain(name: &str) -> TaskStep {
    StoredStep::Legacy(name.into()).into()
}

#[test]
fn task_reminders_follow_pending_days_and_respect_exceptions() {
    let monday = Local.with_ymd_and_hms(2026, 5, 11, 8, 30, 0).unwrap();
    let tuesday = monday + Duration::days(1);
    let timing = TaskTiming {
        time: Some("08:30".into()),
        notify: true,
        urgent: false,
    };
    let mut data = Data::default();
    for carry in [false, true] {
        data.apply(
            Action::Task {
                day: monday.date_naive(),
                title: "Comprar pão".into(),
                timing: timing.clone(),
                carry,
                category: None,
                steps: Vec::new(),
            },
            monday,
            None,
        )
        .unwrap();
    }
    data.apply(
        Action::AddRoutine {
            start: monday.date_naive(),
            title: "Caminhar".into(),
            weekdays: vec![1, 2, 3],
            timing,
            category: None,
            steps: Vec::new(),
        },
        monday,
        None,
    )
    .unwrap();
    assert_eq!(data.due_tasks(monday).len(), 3);
    assert!(data.due_tasks(monday + Duration::minutes(1)).is_empty());
    data.apply(
        Action::ToggleRoutine {
            id: 3,
            day: monday.date_naive(),
        },
        monday,
        None,
    )
    .unwrap();
    assert_eq!(data.due_tasks(monday).len(), 2);
    assert_eq!(data.due_tasks(tuesday).len(), 2);
    data.apply(
        Action::SkipRoutine {
            id: 3,
            day: tuesday.date_naive(),
        },
        tuesday,
        None,
    )
    .unwrap();
    assert_eq!(
        data.due_tasks(tuesday),
        vec![("2".into(), "Comprar pão".into(), false)]
    );
    data.apply(
        Action::ToggleTask {
            id: 2,
            day: Some(tuesday.date_naive()),
        },
        tuesday,
        None,
    )
    .unwrap();
    assert_eq!(data.tasks[1].completed_on, Some(tuesday.date_naive()));
    assert!(data.due_tasks(tuesday).is_empty());
    assert_eq!(
        data.due_tasks(tuesday + Duration::days(1)),
        vec![("3".into(), "Caminhar".into(), false)]
    );
    data.validate().unwrap();
    for time in [None, Some("24:00".into()), Some("8:30".into())] {
        assert!(TaskTiming {
            time,
            notify: true,
            urgent: false,
        }
        .validate()
        .is_err());
    }
}

#[test]
fn urgent_reminders_are_individual_and_legacy_timings_default_to_nonurgent() {
    let now = Local.with_ymd_and_hms(2026, 12, 13, 8, 30, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    let action = serde_json::json!({"type":"task","day":day,"title":"Rotina","carry":false,
    "timing":{"time":"08:30","notify":true,"urgent":true},
    "steps":[
        {"name":"Normal","timing":{"time":"08:30","notify":true}},
        {"name":"Urgente","timing":{"time":"08:30","notify":true,"urgent":true}}
    ]});
    data.apply(serde_json::from_value(action).unwrap(), now, None)
        .unwrap();

    assert_eq!(
        data.due_tasks(now),
        vec![
            ("1".into(), "Rotina".into(), true),
            ("1:step:0:Normal".into(), "Rotina · Normal".into(), false),
            ("1:step:0:Urgente".into(), "Rotina · Urgente".into(), true),
        ]
    );
    assert!(TaskTiming {
        time: Some("08:30".into()),
        notify: false,
        urgent: true,
    }
    .validate()
    .is_err());

    let legacy: Data = serde_json::from_str(r#"{"tasks":[{"id":1,"day":"2026-12-13","title":"Legada","done":false,"timing":{"time":"08:30","notify":true},"steps":[{"name":"Etapa","timing":{"time":"08:30","notify":true}}]}],"next_id":1}"#).unwrap();
    assert!(!legacy.tasks[0].timing.urgent);
    assert!(!legacy.tasks[0].steps[0].timing.urgent);
    let serialized = serde_json::to_value(&legacy).unwrap();
    assert!(serialized["tasks"][0]["timing"].get("urgent").is_none());
    assert!(serialized["tasks"][0]["steps"][0]["timing"]
        .get("urgent")
        .is_none());
    legacy.validate().unwrap();
}

#[test]
fn recurring_routines_keep_occurrence_state_and_end_from_selected_date() {
    let monday = Local.with_ymd_and_hms(2026, 5, 11, 10, 0, 0).unwrap();
    let mut data = Data::default();
    data.apply(
        Action::AddRoutine {
            timing: TaskTiming::default(),
            title: "Arrumar a mesa".into(),
            start: monday.date_naive(),
            weekdays: vec![1, 3, 5],
            category: None,
            steps: Vec::new(),
        },
        monday,
        None,
    )
    .unwrap();
    let id = data.routines[0].id;
    let wednesday = monday.date_naive() + Duration::days(2);
    let friday = monday.date_naive() + Duration::days(4);
    data.apply(
        Action::ToggleRoutine {
            id,
            day: monday.date_naive(),
        },
        monday,
        None,
    )
    .unwrap();
    data.apply(Action::SkipRoutine { id, day: wednesday }, monday, None)
        .unwrap();
    data.apply(Action::EndRoutine { id, day: friday }, monday, None)
        .unwrap();
    assert_eq!(data.routines[0].done, vec![monday.date_naive()]);
    assert_eq!(data.routines[0].skipped, vec![wednesday]);
    assert_eq!(data.routines[0].until, Some(friday.pred_opt().unwrap()));
    assert!(data
        .apply(Action::ToggleRoutine { id, day: friday }, monday, None)
        .is_err());
    data.validate().unwrap();

    let restored: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
    restored.validate().unwrap();
    assert_eq!(restored.routines[0].done, data.routines[0].done);
    assert_eq!(restored.routines[0].skipped, data.routines[0].skipped);
    assert_eq!(restored.routines[0].until, data.routines[0].until);

    data.apply(
        Action::EndRoutine {
            id,
            day: monday.date_naive(),
        },
        monday,
        None,
    )
    .unwrap();
    assert!(data.routines.is_empty());
}

#[test]
fn routine_actions_reject_invalid_schedules_and_dates() {
    let monday = Local.with_ymd_and_hms(2026, 5, 11, 10, 0, 0).unwrap();
    for weekdays in [vec![], vec![0], vec![1, 1], vec![8]] {
        let mut data = Data::default();
        assert!(data
            .apply(
                Action::AddRoutine {
                    timing: TaskTiming::default(),
                    title: "Ler".into(),
                    start: monday.date_naive(),
                    weekdays,
                    category: None,
                    steps: Vec::new(),
                },
                monday,
                None
            )
            .is_err());
    }
    let mut data = Data::default();
    data.apply(
        Action::AddRoutine {
            timing: TaskTiming::default(),
            title: "Ler".into(),
            start: monday.date_naive(),
            weekdays: vec![1],
            category: None,
            steps: Vec::new(),
        },
        monday,
        None,
    )
    .unwrap();
    let id = data.routines[0].id;
    assert!(data
        .apply(
            Action::ToggleRoutine {
                id,
                day: monday.date_naive() + Duration::days(1)
            },
            monday,
            None
        )
        .is_err());
    assert!(data
        .apply(
            Action::ToggleRoutine {
                id: id + 1,
                day: monday.date_naive()
            },
            monday,
            None
        )
        .is_err());
    assert!(serde_json::from_str::<Data>(r#"{"routines":[{"id":1,"title":"Ler","start":"2026-05-11","weekdays":[],"done":[],"skipped":[],"until":null}],"next_id":1}"#).unwrap().validate().is_err());
    let legacy: Data = serde_json::from_str(r#"{"tasks":[{"id":1,"day":"2026-05-11","title":"Tarefa antiga","done":false}],"next_id":1}"#).unwrap();
    assert!(legacy.routines.is_empty());
    legacy.validate().unwrap();
}

#[test]
fn task_steps_track_partial_completion_and_preserve_matching_steps_when_edited() {
    let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
    let day = now.date_naive();
    let tomorrow = day.succ_opt().unwrap();
    let mut data = Data::default();
    data.apply(
        Action::Task {
            day,
            title: "Escovar os dentes".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: None,
            steps: vec![plain("Escovar"), plain("Enxaguar"), plain("Fio dental")],
        },
        now,
        None,
    )
    .unwrap();
    let id = data.tasks[0].id;

    data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
        .unwrap();
    assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0]));
    assert!(!data.tasks[0].done);
    let partial = serde_json::to_value(&data).unwrap();
    assert!(data
        .apply(
            Action::ToggleTaskStep {
                id,
                day: tomorrow,
                index: 1,
            },
            now,
            None,
        )
        .is_err());
    assert_eq!(serde_json::to_value(&data).unwrap(), partial);

    data.apply(
        Action::RenameTask {
            id,
            title: "Escovar os dentes".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: None,
            steps: vec![plain("FIO DENTAL"), plain("Escovar"), plain("Enxaguar")],
        },
        now,
        None,
    )
    .unwrap();
    assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![1]));
    data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
        .unwrap();
    assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0, 1]));
    data.apply(Action::ToggleTaskStep { id, day, index: 2 }, now, None)
        .unwrap();
    assert!(data.tasks[0].done);
    assert!(data.tasks[0].checked.is_empty());

    data.apply(Action::ToggleTaskStep { id, day, index: 1 }, now, None)
        .unwrap();
    assert!(!data.tasks[0].done);
    assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0, 2]));
    data.validate().unwrap();
    let restored: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
    restored.validate().unwrap();
    assert_eq!(restored.tasks[0].checked, data.tasks[0].checked);
}

#[test]
fn completing_the_remaining_step_by_editing_a_task_keeps_completion_consistent() {
    let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    data.apply(
        Action::Task {
            day,
            title: "Rotina".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: None,
            steps: vec![plain("Feito"), plain("Pendente")],
        },
        now,
        None,
    )
    .unwrap();
    let id = data.tasks[0].id;
    data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
        .unwrap();
    data.apply(
        Action::RenameTask {
            id,
            title: "Rotina".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: None,
            steps: vec![plain("Feito")],
        },
        now,
        None,
    )
    .unwrap();

    assert!(data.tasks[0].done);
    assert!(data.tasks[0].checked.is_empty());
    data.validate().unwrap();
}

#[test]
fn routine_steps_are_tracked_per_occurrence_and_cleared_when_skipped() {
    let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    data.apply(
        Action::AddRoutine {
            timing: TaskTiming::default(),
            title: "Higiene".into(),
            start: day,
            weekdays: vec![2],
            category: None,
            steps: vec![plain("Escovar"), plain("Fio dental")],
        },
        now,
        None,
    )
    .unwrap();
    let id = data.routines[0].id;
    data.apply(Action::ToggleRoutineStep { id, day, index: 0 }, now, None)
        .unwrap();
    assert_eq!(data.routines[0].checked.get(&day), Some(&vec![0]));
    data.apply(Action::SkipRoutine { id, day }, now, None)
        .unwrap();
    assert!(data.routines[0].checked.is_empty());
    assert!(data.routines[0].skipped.contains(&day));
    data.apply(Action::SkipRoutine { id, day }, now, None)
        .unwrap();

    data.apply(Action::ToggleRoutineStep { id, day, index: 0 }, now, None)
        .unwrap();
    data.apply(Action::ToggleRoutineStep { id, day, index: 1 }, now, None)
        .unwrap();
    assert!(data.routines[0].done.contains(&day));
    assert!(data.routines[0].checked.is_empty());
    data.apply(Action::ToggleRoutineStep { id, day, index: 1 }, now, None)
        .unwrap();
    assert!(!data.routines[0].done.contains(&day));
    assert_eq!(data.routines[0].checked.get(&day), Some(&vec![0]));
    data.validate().unwrap();
}

#[test]
fn categories_and_manual_order_cover_tasks_and_routines() {
    let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    data.apply(
        Action::Category {
            name: "Casa".into(),
        },
        now,
        None,
    )
    .unwrap();
    data.apply(
        Action::Category {
            name: "Estudo".into(),
        },
        now,
        None,
    )
    .unwrap();
    let home = data.categories[0].id;
    let study = data.categories[1].id;
    assert!(data
        .apply(
            Action::Category {
                name: "CASA".into()
            },
            now,
            None
        )
        .is_err());
    data.apply(
        Action::Task {
            day,
            title: "Lavar louça".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: Some(home),
            steps: Vec::new(),
        },
        now,
        None,
    )
    .unwrap();
    data.apply(
        Action::AddRoutine {
            timing: TaskTiming::default(),
            title: "Ler".into(),
            start: day,
            weekdays: vec![2],
            category: Some(study),
            steps: Vec::new(),
        },
        now,
        None,
    )
    .unwrap();
    data.apply(
        Action::ReorderCategories {
            ids: vec![study, home],
            slots: Some([2, 1]),
        },
        now,
        None,
    )
    .unwrap();
    let task_id = data.tasks[0].id;
    let routine_id = data.routines[0].id;
    data.apply(
        Action::ReorderTasks {
            ids: vec![routine_id, task_id],
            id: routine_id,
            category: Some(home),
        },
        now,
        None,
    )
    .unwrap();
    assert_eq!(data.task_order, vec![routine_id, task_id]);
    assert_eq!(data.routines[0].category, Some(home));
    assert_eq!(data.category_slots, Some([2, 1]));
    assert!(data
        .apply(
            Action::ReorderTasks {
                ids: vec![task_id, task_id],
                id: task_id,
                category: None,
            },
            now,
            None,
        )
        .is_err());
    assert!(data
        .apply(
            Action::ReorderCategories {
                ids: vec![1, 1],
                slots: None
            },
            now,
            None
        )
        .is_err());

    data.apply(
        Action::Task {
            day,
            title: "Guardar compras".into(),
            timing: TaskTiming::default(),
            carry: false,
            category: None,
            steps: Vec::new(),
        },
        now,
        None,
    )
    .unwrap();
    let extra_task_id = data.tasks[1].id;
    assert_eq!(data.task_order, vec![routine_id, task_id, extra_task_id]);
    data.apply(Action::DeleteCategory { id: home }, now, None)
        .unwrap();
    assert_eq!(data.category_slots, Some([2, 1]));
    assert_eq!(data.tasks[0].category, None);
    assert_eq!(data.routines[0].category, None);
    data.apply(Action::DeleteTask { id: task_id }, now, None)
        .unwrap();
    assert_eq!(data.task_order, vec![routine_id, extra_task_id]);
    data.validate().unwrap();

    let imported: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
    imported.validate().unwrap();
    assert_eq!(imported.task_order, data.task_order);
    assert_eq!(imported.categories.len(), 1);
    assert_eq!(imported.category_slots, data.category_slots);
    data.apply(
        Action::Category {
            name: "Nova".into(),
        },
        now,
        None,
    )
    .unwrap();
    assert!(data.validate().is_ok());
}

#[test]
fn deleting_task_is_idempotent_and_keeps_other_tasks() {
    let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    for title in ["Revisar notas", "Ler capítulo"] {
        data.apply(
            Action::Task {
                timing: TaskTiming::default(),
                carry: false,
                day,
                title: title.into(),
                category: None,
                steps: Vec::new(),
            },
            now,
            None,
        )
        .unwrap();
    }
    data.apply(Action::ToggleTask { day: None, id: 2 }, now, None)
        .unwrap();

    data.apply(Action::DeleteTask { id: 1 }, now, None).unwrap();
    data.apply(Action::DeleteTask { id: 1 }, now, None).unwrap();

    assert_eq!(data.tasks.len(), 1);
    assert_eq!(data.tasks[0].id, 2);
    assert_eq!(data.tasks[0].title, "Ler capítulo");
    assert!(data.tasks[0].done);
    data.validate().unwrap();
}

#[test]
fn recurring_step_alerts_follow_the_selected_occurrence_and_survive_edits() {
    let now = Local.with_ymd_and_hms(2026, 12, 13, 7, 30, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    let step =
        |time: &str| serde_json::json!({"name":"Escovar","timing":{"time":time,"notify":true}});
    let action = serde_json::json!({"type":"add_routine","start":day,"title":"Dentes","weekdays":[1,2,3,4,5,6,7],
        "steps":[step("07:30"),step("13:00"),"Sem horário",{"name":"Só horário","timing":{"time":"07:30"}}]});
    data.apply(serde_json::from_value(action).unwrap(), now, None)
        .unwrap();
    assert_eq!(data.due_tasks(now).len(), 1);
    data.apply(
        Action::ToggleRoutineStep {
            id: 1,
            day,
            index: 0,
        },
        now,
        None,
    )
    .unwrap();
    let edit = serde_json::json!({"type":"edit_routine","id":1,"title":"Dentes","timing":{},
        "steps":[step("13:00"),step("07:30")]});
    data.apply(serde_json::from_value(edit).unwrap(), now, None)
        .unwrap();
    assert!(data.due_tasks(now).is_empty());
    assert_eq!(
        data.due_tasks(now + Duration::minutes(330))[0].1,
        "Dentes · Escovar"
    );
    let tomorrow = now + Duration::days(1);
    assert_eq!(data.due_tasks(tomorrow).len(), 1);
    data.apply(
        Action::SkipRoutine {
            id: 1,
            day: tomorrow.date_naive(),
        },
        now,
        None,
    )
    .unwrap();
    assert!(data.due_tasks(tomorrow).is_empty());
    data.validate().unwrap();
}

#[test]
fn carried_steps_only_notify_while_pending_and_reject_invalid_schedules() {
    let now = Local.with_ymd_and_hms(2026, 12, 13, 7, 30, 0).unwrap();
    let day = now.date_naive();
    let mut data = Data::default();
    let mut action = serde_json::json!({"type":"task","day":day,"title":"Casa","carry":true,
        "timing":{"time":"07:30","notify":true},
        "steps":[{"name":"Lavar","timing":{"time":"07:30","notify":true}},{"name":"Secar","timing":{"time":"07:30","notify":true}}]});
    data.apply(serde_json::from_value(action.clone()).unwrap(), now, None)
        .unwrap();
    let tomorrow = now + Duration::days(1);
    assert_eq!(data.due_tasks(tomorrow).len(), 3);
    data.apply(
        Action::ToggleTaskStep {
            id: 1,
            day,
            index: 0,
        },
        now,
        None,
    )
    .unwrap();
    let due = data.due_tasks(tomorrow);
    assert_eq!(due.len(), 2);
    assert_eq!(due[1].1, "Casa · Secar");
    data.apply(
        Action::ToggleTaskStep {
            id: 1,
            day: tomorrow.date_naive(),
            index: 1,
        },
        tomorrow,
        None,
    )
    .unwrap();
    assert!(data.due_tasks(tomorrow).is_empty());
    data.validate().unwrap();
    action["steps"][0]["timing"]["time"] = serde_json::json!("25:00");
    assert!(data
        .apply(serde_json::from_value(action).unwrap(), now, None)
        .is_err());
    let mut invalid = serde_json::to_value(&data).unwrap();
    invalid["tasks"][0]["steps"][0]["timing"]["time"] = serde_json::Value::Null;
    assert!(serde_json::from_value::<Data>(invalid)
        .unwrap()
        .validate()
        .is_err());
}

#[test]
fn category_slots_are_backward_compatible_and_validated() {
    let legacy: Data =
        serde_json::from_str(r#"{"categories":[{"id":1,"name":"Casa"}],"next_id":1}"#).unwrap();
    assert_eq!(legacy.category_slots, None);
    legacy.validate().unwrap();
    let mut data = legacy;
    data.apply(
        Action::ReorderCategories {
            ids: vec![1],
            slots: Some([0, 0]),
        },
        Local::now(),
        None,
    )
    .unwrap_err();
}

#[test]
fn removing_one_category_keeps_adjacent_special_sections_distinct() {
    for slots in [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]] {
        let mut data = Data::default();
        let now = Local::now();
        data.apply(
            Action::Category {
                name: "Casa".into(),
            },
            now,
            None,
        )
        .unwrap();
        let id = data.categories[0].id;
        data.apply(
            Action::ReorderCategories {
                ids: vec![id],
                slots: Some(slots),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::DeleteCategory { id }, now, None)
            .unwrap();
        data.validate().unwrap();
        let [goals, uncategorized] = data.category_slots.unwrap();
        assert_ne!(goals, uncategorized);
        assert_eq!(goals < uncategorized, slots[0] < slots[1]);
        data.apply(
            Action::Category {
                name: "Nova".into(),
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(
            data.category_slots,
            Some(if goals == 0 { [0, 2] } else { [1, 0] })
        );
        data.validate().unwrap();
    }
}
