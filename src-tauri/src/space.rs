use crate::study::{Action, Data, Result};
use crate::{storage, Store};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, path::PathBuf, time::Instant};

/// A janela reconhece este texto e pergunta antes de pausar o outro espaço.
pub(crate) const OTHER_RUNNING: &str = "OUTRO_ESPACO_EM_ANDAMENTO";

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Space {
    #[default]
    Study,
    Work,
}

// As mensagens nascem com o vocabulário do estudo. O gênero muda junto, por isso a troca é por trecho.
const WORK_WORDS: [(&str, &str); 13] = [
    ("Matéria não encontrada", "Projeto não encontrado"),
    (
        "Reative a matéria antes de usá-la",
        "Reative o projeto antes de usá-lo",
    ),
    ("uma matéria arquivada", "um projeto arquivado"),
    ("Essa matéria", "Esse projeto"),
    ("arquivar a matéria", "arquivar o projeto"),
    ("uma matéria diferente", "um projeto diferente"),
    ("um exercício da matéria", "uma tarefa do projeto"),
    ("Exercício não encontrado", "Tarefa não encontrada"),
    ("Exercício não planejado", "Tarefa não planejada"),
    (
        "O exercício já está planejado",
        "A tarefa já está planejada",
    ),
    ("O exercício tem", "A tarefa tem"),
    ("Corrija os exercícios", "Corrija as tarefas"),
    ("sessão da matéria", "sessão do projeto"),
];

impl Space {
    pub(crate) fn other(self) -> Self {
        match self {
            Self::Study => Self::Work,
            Self::Work => Self::Study,
        }
    }

    fn words(self, message: String) -> String {
        match self {
            Self::Study => message,
            Self::Work => WORK_WORDS
                .iter()
                .fold(message, |text, (study, work)| text.replace(study, work)),
        }
    }

    /// Só o Trabalho recebe marca, para os avisos do estudo continuarem como sempre.
    pub(crate) fn title(self, text: &str) -> String {
        match self {
            Self::Study => text.into(),
            Self::Work => format!("{text} · Trabalho"),
        }
    }
}

/// Sessão do outro espaço que precisa continuar à vista.
#[derive(Clone, Serialize)]
struct OtherSession {
    space: Space,
    subject: String,
    seconds: u64,
    interrupted: bool,
}

#[derive(Clone, Serialize)]
pub(crate) struct Snapshot {
    space: Space,
    data: Data,
    interrupted: bool,
    elapsed: u64,
    today: String,
    review_days: BTreeSet<NaiveDate>,
    other: Option<OtherSession>,
}

pub(crate) struct Spaces {
    pub(crate) backups: PathBuf,
    current: Space,
    study: Store,
    work: Store,
}

impl Spaces {
    pub(crate) fn new(study: Store, work: Store, backups: PathBuf) -> Self {
        Self {
            backups,
            current: Space::default(),
            study,
            work,
        }
    }

    pub(crate) fn select(&mut self, space: Space) {
        self.current = space;
    }

    pub(crate) fn store(&self, space: Space) -> &Store {
        match space {
            Space::Study => &self.study,
            Space::Work => &self.work,
        }
    }

    pub(crate) fn store_mut(&mut self, space: Space) -> &mut Store {
        match space {
            Space::Study => &mut self.study,
            Space::Work => &mut self.work,
        }
    }

    pub(crate) fn current(&self) -> &Store {
        self.store(self.current)
    }

    pub(crate) fn current_mut(&mut self) -> &mut Store {
        self.store_mut(self.current)
    }

    pub(crate) fn running(&self) -> bool {
        self.study.running.is_some() || self.work.running.is_some()
    }

    pub(crate) fn pause_if_running(&mut self) -> Result<()> {
        let study = self.study.pause_if_running();
        self.work.pause_if_running().and(study)
    }

    /// Aplica a ação com no máximo um cronômetro em andamento entre os espaços.
    pub(crate) fn apply(&mut self, space: Space, action: Action, pause_other: bool) -> Result<()> {
        let at = Instant::now();
        let store = self.store(space);
        let data = store
            .prepare(action, at)
            .map_err(|error| space.words(error))?;
        let starts = store.running.is_none()
            && data.active != store.data.active
            && data.active.as_ref().is_some_and(|a| a.started.is_some());
        if starts && self.store(space.other()).running.is_some() {
            if !pause_other {
                return Err(OTHER_RUNNING.into());
            }
            self.store_mut(space.other()).pause_if_running()?;
        }
        self.store_mut(space).commit(data, at)
    }

    pub(crate) fn snapshot(&self) -> Snapshot {
        self.snapshot_of(self.current)
    }

    pub(crate) fn snapshot_of(&self, space: Space) -> Snapshot {
        let store = self.store(space);
        let other = self.store(space.other());
        let visible = other.running.is_some() || other.interrupted();
        Snapshot {
            space,
            data: store.data.clone(),
            interrupted: store.interrupted(),
            elapsed: store.elapsed(),
            today: chrono::Local::now().date_naive().to_string(),
            review_days: store.review_days.clone(),
            other: other
                .data
                .open_session()
                .filter(|_| visible)
                .map(|(subject, seconds)| OtherSession {
                    space: space.other(),
                    subject: subject.into(),
                    seconds: seconds + other.elapsed(),
                    interrupted: other.interrupted(),
                }),
        }
    }

    /// Espaço cuja sessão aparece na bandeja: a que está contando, a interrompida ou a pausada.
    pub(crate) fn featured(&self) -> Space {
        let order = [self.current, self.current.other()];
        let find = |test: &dyn Fn(&Store) -> bool| {
            order.into_iter().find(|space| test(self.store(*space)))
        };
        find(&|store| store.running.is_some())
            .or_else(|| find(&|store| store.interrupted()))
            .or_else(|| find(&|store| store.data.active.is_some()))
            .unwrap_or(self.current)
    }

    /// Resumo da sessão para a janela e a bandeja, com a ação oferecida no menu.
    pub(crate) fn session_status(&self) -> Option<(String, &'static str)> {
        let space = self.featured();
        let (text, action) = self.store(space).session_status()?;
        Some(match space {
            Space::Study => (text, action),
            Space::Work => (format!("Trabalho · {text}"), action),
        })
    }

    pub(crate) fn backup(&self) -> Result<PathBuf> {
        storage::backup(&self.study.path, &self.work.path, &self.backups)
    }

    /// Informa se o arquivo tinha o Trabalho. Um backup anterior aos espaços traz só o estudo.
    pub(crate) fn restore(&mut self, input: impl std::io::Read) -> Result<bool> {
        if self.running() {
            return Err("Pause a sessão antes de restaurar.".into());
        }
        let (study, work) =
            storage::restore(&self.study.path, &self.work.path, &self.backups, input)?;
        (self.study.data, self.study.review_days) = study;
        let has_work = work.is_some();
        if let Some(work) = work {
            (self.work.data, self.work.review_days) = work;
        }
        Ok(has_work)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn spaces(dir: &std::path::Path) -> Spaces {
        let open = |name: &str| Store::open(dir.join(name)).unwrap();
        let mut spaces = Spaces::new(
            open("horas.sqlite3"),
            open("trabalho.sqlite3"),
            dir.join("backups"),
        );
        for (space, name) in [(Space::Study, "Canto"), (Space::Work, "Site")] {
            act(
                &mut spaces,
                space,
                json!({"type":"subject","name":name}),
                false,
            )
            .unwrap();
        }
        spaces
    }

    fn act(
        spaces: &mut Spaces,
        space: Space,
        action: serde_json::Value,
        pause_other: bool,
    ) -> Result<()> {
        spaces.apply(space, serde_json::from_value(action).unwrap(), pause_other)
    }

    fn names(data: &Data) -> Vec<String> {
        let data = serde_json::to_value(data).unwrap();
        let subjects = data["subjects"].as_array().unwrap();
        subjects
            .iter()
            .map(|subject| subject["name"].as_str().unwrap().into())
            .collect()
    }

    fn start() -> serde_json::Value {
        json!({"type":"start","subject":1})
    }

    #[test]
    fn only_one_space_counts_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let mut spaces = spaces(dir.path());
        act(&mut spaces, Space::Study, start(), false).unwrap();

        assert_eq!(
            act(&mut spaces, Space::Work, start(), false).unwrap_err(),
            OTHER_RUNNING
        );
        assert!(spaces.study.running.is_some());
        assert!(spaces.work.data.active.is_none());

        // Uma ação recusada no destino não pausa a sessão de origem.
        let missing = json!({"type":"start","subject":99});
        assert_eq!(
            act(&mut spaces, Space::Work, missing, true).unwrap_err(),
            "Projeto não encontrado."
        );
        assert!(spaces.study.running.is_some());

        act(&mut spaces, Space::Work, start(), true).unwrap();
        assert!(spaces.study.running.is_none() && !spaces.study.interrupted());
        assert!(spaces.work.running.is_some());

        // Outras ações seguem livres com o outro espaço em andamento.
        act(
            &mut spaces,
            Space::Study,
            json!({"type":"subject","name":"Física"}),
            false,
        )
        .unwrap();
        assert_eq!(
            act(&mut spaces, Space::Study, json!({"type":"resume"}), false).unwrap_err(),
            OTHER_RUNNING
        );

        spaces.pause_if_running().unwrap();
        assert!(!spaces.running());
        let saved = storage::open(&dir.path().join("trabalho.sqlite3")).unwrap();
        assert!(saved.active.unwrap().started.is_none());
    }

    #[test]
    fn tray_follows_the_session_that_is_counting() {
        let dir = tempfile::tempdir().unwrap();
        let mut spaces = spaces(dir.path());
        assert!(spaces.session_status().is_none());
        act(&mut spaces, Space::Study, start(), false).unwrap();
        act(&mut spaces, Space::Work, start(), true).unwrap();
        assert_eq!(
            spaces.session_status().unwrap(),
            ("Trabalho · Site · 0 min".into(), "Pausar")
        );
        let shown = serde_json::to_value(spaces.snapshot()).unwrap();
        assert_eq!(shown["space"], "study");
        assert_eq!(shown["other"]["subject"], "Site");

        spaces.pause_if_running().unwrap();
        assert_eq!(spaces.featured(), Space::Study);
        assert!(serde_json::to_value(spaces.snapshot()).unwrap()["other"].is_null());
        spaces.select(Space::Work);
        assert_eq!(spaces.featured(), Space::Work);
    }

    #[test]
    fn restores_both_spaces_and_keeps_work_with_an_older_backup() {
        let dir = tempfile::tempdir().unwrap();
        let mut spaces = spaces(dir.path());
        let day = chrono::Local::now().date_naive();
        storage::save_review(
            &spaces.work.path,
            day,
            "Reunião",
            "",
            storage::AudioChange::Keep,
        )
        .unwrap();
        let both = spaces.backup().unwrap();
        let older = storage::backup(
            &spaces.study.path,
            &dir.path().join("ausente.sqlite3"),
            &dir.path().join("antigos"),
        )
        .unwrap();

        for space in [Space::Study, Space::Work] {
            act(
                &mut spaces,
                space,
                json!({"type":"subject","name":"Depois"}),
                false,
            )
            .unwrap();
        }
        let count = |spaces: &Spaces, space| names(&spaces.store(space).data).len();
        assert!(!spaces.restore(std::fs::File::open(older).unwrap()).unwrap());
        assert_eq!(count(&spaces, Space::Study), 1);
        assert_eq!(count(&spaces, Space::Work), 2);

        act(&mut spaces, Space::Study, start(), false).unwrap();
        let file = || std::fs::File::open(&both).unwrap();
        assert!(spaces.restore(file()).is_err());
        spaces.pause_if_running().unwrap();
        assert!(spaces.restore(file()).unwrap());
        assert_eq!(count(&spaces, Space::Work), 1);
        assert_eq!(spaces.work.review_days, BTreeSet::from([day]));
        assert!(spaces.study.review_days.is_empty());
        let reopened = storage::open(&spaces.work.path).unwrap();
        assert_eq!(names(&reopened)[0], "Site");
        assert_eq!(
            storage::review(&spaces.work.path, day).unwrap().note,
            "Reunião"
        );
    }

    #[test]
    fn work_messages_leave_no_study_words() {
        let source = include_str!("study.rs");
        let source = source.split("#[cfg(test)]").next().unwrap();
        for text in source.split('"').skip(1).step_by(2) {
            // As aulas existem só no estudo.
            if text.contains(' ') && !text.contains("aula") {
                let text = Space::Work.words(text.into()).to_lowercase();
                assert!(
                    !["matéria", "exercício", "estud"]
                        .iter()
                        .any(|word| text.contains(word)),
                    "{text}"
                );
            }
        }
    }
}
