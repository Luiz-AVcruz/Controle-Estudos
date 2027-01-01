import { useContext, useEffect, useRef, useState } from 'react';
import { withSection, type PreferenceSection, type PreferencesState, type Reminder } from './preference-fields';
import { SpaceContext, speech } from './space';

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function reminderLabel({ kind, space }: Reminder) {
  return kind === 'study' ? speech[space]('Hora de estudar') : 'Metas pendentes';
}

export function usePreferences() {
  const [saved, setSaved] = useState<PreferencesState>();
  const [draft, setDraft] = useState<PreferencesState>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [feedback, setFeedback] = useState<PreferenceSection>();
  const revision = useRef(0);
  const savingLock = useRef(false);

  useEffect(() => {
    let mounted = true;
    window
      .__TAURI__!.core.invoke<PreferencesState>('preferences')
      .then((value) => {
        if (!mounted) return;
        setSaved(value);
        setDraft(value);
      })
      .catch((reason) => {
        if (mounted) setError(String(reason));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  function update(updateValue: (current: PreferencesState) => PreferencesState) {
    revision.current++;
    setDraft((current) => (current ? updateValue(current) : current));
    setError('');
    setMessage('');
  }

  async function save(section: PreferenceSection) {
    if (!draft || !saved || savingLock.current) return;
    savingLock.current = true;
    const revisionAtStart = revision.current;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const value = await window.__TAURI__!.core.invoke<PreferencesState>('save_preferences', {
        preferences: withSection(saved, draft, section),
      });
      setSaved(value);
      if (revision.current === revisionAtStart) setDraft((current) => current && withSection(current, value, section));
      setMessage('Preferências salvas.');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setFeedback(section);
      savingLock.current = false;
      setSaving(false);
    }
  }

  async function testNotification(alarmSeconds?: number) {
    setTesting(true);
    setError('');
    setMessage('');
    try {
      await window.__TAURI__!.core.invoke<void>('test_notification', { alarmSeconds });
      if (alarmSeconds === undefined) setMessage('Notificação de teste enviada.');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setFeedback(alarmSeconds === undefined ? 'reminders' : 'alarm');
      setTesting(false);
    }
  }

  function changed(section: PreferenceSection) {
    return !!saved && !!draft && JSON.stringify(saved) !== JSON.stringify(withSection(saved, draft, section));
  }

  return { saved, draft, loading, saving, testing, error, message, feedback, update, save, testNotification, changed };
}

const titles = { reminders: 'Lembretes', alarm: 'Despertador', startup: 'Inicialização e bandeja' };

export function Preferences({
  section,
  preferences,
}: {
  section: PreferenceSection;
  preferences: ReturnType<typeof usePreferences>;
}) {
  const { saved, draft, loading, saving, testing, error, message, feedback, update, save, testNotification } =
    preferences;
  const space = useContext(SpaceContext);
  const t = speech[space];
  const reminders = draft?.reminders.filter((reminder) => reminder.space === space);
  const changed = preferences.changed(section);

  function addReminder(kind: Reminder['kind']) {
    update((current) => ({
      ...current,
      reminders: [
        ...current.reminders,
        {
          id: Math.max(0, ...current.reminders.map((reminder) => reminder.id)) + 1,
          kind,
          space,
          time: kind === 'study' ? '09:00' : '20:00',
          weekdays: [1, 2, 3, 4, 5],
          enabled: false,
          urgent: false,
        },
      ],
    }));
  }

  return (
    <section className="preferences" aria-labelledby="preferences-title">
      <div className="preferences-heading">
        <h3 id="preferences-title">{titles[section]}</h3>
        {section !== 'startup' && (
          <button
            type="button"
            className="text-action"
            onClick={() => void testNotification(section === 'alarm' ? draft?.alarm_seconds : undefined)}
            disabled={!draft || testing || saving}
          >
            {section === 'alarm' ? 'Testar som' : 'Testar notificação'}
          </button>
        )}
      </div>
      {section === 'reminders' && (
        <p className="muted">No Linux, os avisos funcionam com o Horas aberto ou na bandeja.</p>
      )}

      {loading ? (
        <p role="status" className="muted">
          Carregando preferências…
        </p>
      ) : draft && saved ? (
        <>
          <fieldset className="preferences-fields" disabled={saving}>
            {section === 'reminders' && (
              <div className="reminders">
                <div className="preferences-subhead">
                  <button
                    type="button"
                    className="text-action add-action"
                    aria-label={t('Adicionar horário de estudo')}
                    onClick={() => addReminder('study')}
                  >
                    {t('Horário de estudo')}
                  </button>
                  <button
                    type="button"
                    className="text-action add-action"
                    aria-label="Adicionar aviso de metas"
                    onClick={() => addReminder('goals')}
                  >
                    Aviso de metas
                  </button>
                </div>

                {!reminders?.length ? (
                  <p className="muted empty-reminders">Sem lembretes configurados.</p>
                ) : (
                  reminders.map((reminder) => (
                    <fieldset className="reminder" key={reminder.id}>
                      <legend>{reminderLabel(reminder)}</legend>
                      <div className="reminder-topline">
                        <label className="reminder-enabled">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={reminder.enabled}
                            aria-label={`Ativar lembrete de ${reminderLabel(reminder)}`}
                            onChange={(event) =>
                              update((current) => ({
                                ...current,
                                reminders: current.reminders.map((item) =>
                                  item.id === reminder.id ? { ...item, enabled: event.target.checked } : item,
                                ),
                              }))
                            }
                          />
                          <span>{reminder.enabled ? 'Ativado' : 'Desativado'}</span>
                        </label>
                        <label className="reminder-enabled">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={reminder.urgent}
                            onChange={(event) =>
                              update((current) => ({
                                ...current,
                                reminders: current.reminders.map((item) =>
                                  item.id === reminder.id ? { ...item, urgent: event.target.checked } : item,
                                ),
                              }))
                            }
                          />
                          Despertador
                        </label>
                        <button
                          type="button"
                          className="remove-reminder"
                          aria-label={`Remover lembrete de ${reminderLabel(reminder)}`}
                          onClick={() =>
                            update((current) => ({
                              ...current,
                              reminders: current.reminders.filter((item) => item.id !== reminder.id),
                            }))
                          }
                        >
                          Remover
                        </button>
                      </div>
                      <div className="reminder-schedule">
                        <div className="reminder-time">
                          <label htmlFor={`reminder-time-${reminder.id}`}>Horário</label>
                          <input
                            id={`reminder-time-${reminder.id}`}
                            type="time"
                            required
                            value={reminder.time}
                            onChange={(event) =>
                              update((current) => ({
                                ...current,
                                reminders: current.reminders.map((item) =>
                                  item.id === reminder.id ? { ...item, time: event.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </div>
                        <fieldset
                          className="weekday-picker"
                          aria-label={`Dias do lembrete de ${reminderLabel(reminder)}`}
                        >
                          <legend>Repetir</legend>
                          <div>
                            {weekdays.map((label, offset) => {
                              const day = offset + 1;
                              return (
                                <label key={day}>
                                  <input
                                    type="checkbox"
                                    checked={reminder.weekdays.includes(day)}
                                    aria-label={label}
                                    onChange={(event) =>
                                      update((current) => ({
                                        ...current,
                                        reminders: current.reminders.map((item) =>
                                          item.id === reminder.id
                                            ? {
                                                ...item,
                                                weekdays: event.target.checked
                                                  ? [...item.weekdays, day].sort()
                                                  : item.weekdays.filter((value) => value !== day),
                                              }
                                            : item,
                                        ),
                                      }))
                                    }
                                  />
                                  <span>{label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      </div>
                      {!reminder.weekdays.length && <p className="preference-error">Escolha ao menos um dia.</p>}
                    </fieldset>
                  ))
                )}
              </div>
            )}

            {section === 'alarm' && (
              <>
                <p className="muted">
                  O Horas abre e toca um som repetido apenas nos avisos em que você escolher Despertador.
                </p>
                <label className="alarm-duration">
                  Duração do som
                  <select
                    value={draft.alarm_seconds}
                    onChange={(event) =>
                      update((current) => ({ ...current, alarm_seconds: Number(event.target.value) }))
                    }
                  >
                    <option value={0}>Até eu desligar</option>
                    <option value={10}>10 segundos</option>
                    <option value={30}>30 segundos</option>
                    <option value={60}>1 minuto</option>
                    <option value={180}>3 minutos</option>
                    <option value={300}>5 minutos</option>
                  </select>
                </label>
              </>
            )}
            {section === 'startup' && (
              <div className="startup-options">
                <label className="startup-toggle">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={draft.autostart}
                    onChange={(event) =>
                      update((current) => ({
                        ...current,
                        autostart: event.target.checked,
                        startup: event.target.checked && current.tray ? current.startup : 'window',
                      }))
                    }
                  />
                  <span>
                    <strong>Iniciar com o sistema</strong>
                    <small>Abre o Horas automaticamente ao entrar no desktop.</small>
                  </span>
                </label>
                <label className="startup-toggle">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={draft.tray}
                    onChange={(event) =>
                      update((current) => ({
                        ...current,
                        tray: event.target.checked,
                        startup: event.target.checked && current.autostart ? current.startup : 'window',
                      }))
                    }
                  />
                  <span>
                    <strong>Manter na bandeja ao fechar</strong>
                    <small>O cronômetro e os lembretes continuam com a janela fechada.</small>
                  </span>
                </label>
                {draft.autostart && (
                  <div className="startup-destination">
                    <label htmlFor="startup-destination">Ao iniciar, abrir</label>
                    <select
                      id="startup-destination"
                      value={draft.startup}
                      onChange={(event) =>
                        update((current) => ({
                          ...current,
                          startup: event.target.value as PreferencesState['startup'],
                        }))
                      }
                    >
                      <option value="window">Janela do Horas</option>
                      <option value="tray" disabled={!draft.tray}>
                        Bandeja do sistema
                      </option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {feedback === section && error && (
            <p role="alert" className="preference-error">
              {error}
            </p>
          )}
          <div className="preferences-actions">
            <div role="status">
              {feedback === section && message && <p className="preference-status">{message}</p>}
              {changed && <span className="muted">Alterações não salvas</span>}
            </div>
            <button
              type="button"
              className="primary"
              disabled={
                saving ||
                !changed ||
                (section === 'reminders' &&
                  draft.reminders.some((reminder) => !reminder.weekdays.length || !/^\d{2}:\d{2}$/.test(reminder.time)))
              }
              onClick={() => void save(section)}
            >
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </button>
          </div>
        </>
      ) : (
        <p role="alert" className="preference-error">
          {error || 'Não foi possível carregar as preferências.'}
        </p>
      )}
    </section>
  );
}
