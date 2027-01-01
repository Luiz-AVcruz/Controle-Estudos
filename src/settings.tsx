import { useContext, useState } from 'react';
import { FinanceSettings } from './finance';
import { Preferences, usePreferences } from './preferences';
import { SpaceContext, speech } from './space';
import { duration } from './study';
import './preferences.css';

const sections = {
  general: 'Geral',
  reminders: 'Lembretes',
  alarm: 'Despertador',
  startup: 'Inicialização',
  integrations: 'Integrações',
  data: 'Dados e backup',
};

type Section = keyof typeof sections;

const themes = {
  light: 'Claro',
  'light-paper': 'Claro · Papel',
  dark: 'Escuro',
  'dark-moss': 'Escuro · Musgo',
  system: 'Seguir o sistema',
};

type Theme = keyof typeof themes;

export function readPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readTheme(): Theme {
  const stored = readPreference('horas.theme');
  return stored && Object.hasOwn(themes, stored) ? (stored as Theme) : 'light';
}

export function Settings({
  theme,
  setTheme,
  showTasks,
  setShowTasks,
  dailyGoalWeek,
  editDailyGoal,
  highlightShiftedStudy,
  setHighlightShiftedStudy,
  debug,
  setDebug,
  running,
  timerState,
  sessions,
  subjects,
  exercises,
  backup,
  restore,
}: {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  showTasks: boolean;
  setShowTasks: (value: boolean) => void;
  dailyGoalWeek: number[];
  editDailyGoal: () => void;
  highlightShiftedStudy: boolean;
  setHighlightShiftedStudy: (enabled: boolean) => void;
  debug: boolean;
  setDebug: (enabled: boolean) => void;
  running: boolean;
  timerState: string;
  sessions: number;
  subjects: number;
  exercises: number;
  backup: () => void;
  restore: () => void;
}) {
  const [section, setSection] = useState<Section>('general');
  const preferences = usePreferences();
  const space = useContext(SpaceContext);
  const t = speech[space];
  // A única integração é com o Finanças, que atende só o estudo.
  const visible = (Object.keys(sections) as Section[]).filter((key) => space === 'study' || key !== 'integrations');
  const goalDays = dailyGoalWeek.filter((minutes) => minutes > 0).length;
  const generalGoal = !goalDays
    ? 'Sem meta geral definida'
    : dailyGoalWeek.every((minutes) => minutes === dailyGoalWeek[0])
      ? `${duration(dailyGoalWeek[0] * 60)} por dia`
      : `Meta em ${goalDays} ${goalDays === 1 ? 'dia' : 'dias'} por semana`;

  return (
    <section className="settings-view" aria-labelledby="settings-title">
      <header className="period-heading">
        <h2 id="settings-title" className="period-title">
          Configurações
        </h2>
      </header>
      <div className="settings-sections">
        <div className="settings-menu" role="group" aria-label="Seções das configurações">
          {visible.map((key) => {
            const pending = (key === 'reminders' || key === 'alarm' || key === 'startup') && preferences.changed(key);
            return (
              <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>
                {sections[key]}
                {pending && (
                  <span aria-label="Alterações não salvas" role="img" title="Alterações não salvas">
                    ●
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="surface settings-details">
          {section === 'general' && (
            <>
              <section aria-labelledby="appearance-title">
                <h3 id="appearance-title">Aparência</h3>
                <label className="setting-row setting-option">
                  <span>
                    <strong>Mostrar aba Afazeres</strong>
                    <span className="muted" style={{ display: 'block' }}>
                      {t('Ao ocultar, a lista do dia aparece em Estudo.')}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={showTasks}
                    onChange={(e) => setShowTasks(e.target.checked)}
                  />
                </label>
                <div className="setting-row">
                  <label htmlFor="theme">
                    <strong>Tema</strong>
                  </label>
                  <select id="theme" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                    {Object.entries(themes).map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </section>
              <section aria-labelledby="study-preferences-title">
                <h3 id="study-preferences-title">{t('Estudo')}</h3>
                <div className="setting-row">
                  <div>
                    <strong>Meta geral padrão</strong>
                    <p className="muted">{generalGoal}</p>
                  </div>
                  <button type="button" className="text-action" onClick={editDailyGoal}>
                    Editar meta padrão
                  </button>
                </div>
                <label className="setting-row setting-option">
                  <strong>Destacar sessões adiantadas ou compensadas</strong>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={highlightShiftedStudy}
                    onChange={(event) => setHighlightShiftedStudy(event.target.checked)}
                  />
                </label>
              </section>
            </>
          )}
          <div hidden={section !== 'integrations'}>
            <FinanceSettings />
          </div>
          {(section === 'reminders' || section === 'alarm' || section === 'startup') && (
            <Preferences section={section} preferences={preferences} />
          )}
          {section === 'data' && (
            <>
              <section aria-labelledby="data-title">
                <h3 id="data-title">Dados e backup</h3>
                <div className="setting-row">
                  <div>
                    <strong>Backup dos dois espaços</strong>
                    <p className="muted">
                      Inclui sessões, revisões e áudios de Estudo e Trabalho. Arquivos salvos em{' '}
                      <code>~/Misc/Backups/Horas/</code>.
                    </p>
                  </div>
                  <button type="button" onClick={backup}>
                    Criar backup
                  </button>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Restaurar dados</strong>
                    <p className="muted">
                      {running
                        ? 'Pause a sessão antes de restaurar.'
                        : 'O Horas guarda uma cópia dos dados atuais antes de restaurar.'}
                    </p>
                  </div>
                  <button type="button" onClick={restore} disabled={running}>
                    Restaurar backup
                  </button>
                </div>
              </section>
              <section aria-labelledby="advanced-title">
                <h3 id="advanced-title">Avançado</h3>
                <label className="setting-row setting-option">
                  <strong>Modo de depuração</strong>
                  <input type="checkbox" role="switch" checked={debug} onChange={(e) => setDebug(e.target.checked)} />
                </label>
                {debug && (
                  <div className="diagnostics">
                    <h4>Diagnóstico dos dados carregados</h4>
                    <dl>
                      <div>
                        <dt>Cronômetro</dt>
                        <dd>{timerState}</dd>
                      </div>
                      <div>
                        <dt>{t('Matérias')}</dt>
                        <dd>{subjects}</dd>
                      </div>
                      <div>
                        <dt>Sessões</dt>
                        <dd>{sessions}</dd>
                      </div>
                      <div>
                        <dt>{t('Exercícios')}</dt>
                        <dd>{exercises}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
