import { FinanceSettings } from './finance';
import { Preferences } from './preferences';
import { duration } from './study';
import './preferences.css';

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
        <div className="surface settings-details">
          <section aria-labelledby="study-preferences-title">
            <h3 id="study-preferences-title">Estudo</h3>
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
                checked={highlightShiftedStudy}
                onChange={(event) => setHighlightShiftedStudy(event.target.checked)}
              />
            </label>
          </section>
          <section aria-labelledby="appearance-title">
            <h3 id="appearance-title">Aparência</h3>
            <label className="setting-row setting-option">
              <span>
                <strong>Mostrar aba Afazeres</strong>
                <span className="muted" style={{ display: 'block' }}>
                  Ao ocultar, a lista do dia aparece em Estudo.
                </span>
              </span>
              <input type="checkbox" checked={showTasks} onChange={(e) => setShowTasks(e.target.checked)} />
            </label>
            <div className="setting-row">
              <label htmlFor="theme">Tema</label>
              <select id="theme" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                {Object.entries(themes).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </section>
          <FinanceSettings />
          <section aria-labelledby="data-title">
            <h3 id="data-title">Dados</h3>
            <div className="setting-row">
              <div>
                <strong>Backup do estudo</strong>
                <p className="muted">
                  Inclui sessões, revisões e áudios. Arquivos salvos em <code>~/Misc/Backups/Horas/</code>.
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
              <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} />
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
                    <dt>Matérias</dt>
                    <dd>{subjects}</dd>
                  </div>
                  <div>
                    <dt>Sessões</dt>
                    <dd>{sessions}</dd>
                  </div>
                  <div>
                    <dt>Exercícios</dt>
                    <dd>{exercises}</dd>
                  </div>
                </dl>
              </div>
            )}
          </section>
        </div>
        <Preferences />
      </div>
    </section>
  );
}
