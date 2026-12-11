import { useEffect, useRef, useState } from 'react';

type Reminder = {
  id: number;
  kind: 'study' | 'goals';
  time: string;
  weekdays: number[];
  enabled: boolean;
};

type PreferencesState = {
  reminders: Reminder[];
  autostart: boolean;
  tray: boolean;
  startup: 'window' | 'tray';
};

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function reminderLabel(kind: Reminder['kind']) {
  return kind === 'study' ? 'Hora de estudar' : 'Metas pendentes';
}

export function Preferences() {
  const [saved, setSaved] = useState<PreferencesState>();
  const [draft, setDraft] = useState<PreferencesState>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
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

  async function save() {
    if (!draft || savingLock.current) return;
    savingLock.current = true;
    const revisionAtStart = revision.current;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const value = await window.__TAURI__!.core.invoke<PreferencesState>('save_preferences', { preferences: draft });
      setSaved(value);
      if (revision.current === revisionAtStart) setDraft(value);
      setMessage('Preferências salvas.');
    } catch (reason) {
      setError(String(reason));
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  async function testNotification() {
    setTesting(true);
    setError('');
    setMessage('');
    try {
      await window.__TAURI__!.core.invoke<void>('test_notification');
      setMessage('Notificação de teste enviada.');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setTesting(false);
    }
  }

  function addReminder(kind: Reminder['kind']) {
    update((current) => ({
      ...current,
      reminders: [
        ...current.reminders,
        {
          id: Math.max(0, ...current.reminders.map((reminder) => reminder.id)) + 1,
          kind,
          time: kind === 'study' ? '09:00' : '20:00',
          weekdays: [1, 2, 3, 4, 5],
          enabled: false,
        },
      ],
    }));
  }

  const changed = !!saved && !!draft && JSON.stringify(saved) !== JSON.stringify(draft);

  return (
    <section className="surface preferences" aria-labelledby="preferences-title">
      <div className="preferences-heading">
        <h3 id="preferences-title">Lembretes</h3>
        <button
          type="button"
          className="text-action"
          onClick={testNotification}
          disabled={loading || testing || saving}
        >
          {testing ? 'Enviando…' : 'Testar notificação'}
        </button>
      </div>
      <p className="muted">Os avisos aparecem enquanto o Horas estiver aberto ou na bandeja.</p>

      {loading ? (
        <p role="status" className="muted">
          Carregando preferências…
        </p>
      ) : draft && saved ? (
        <>
          <fieldset className="preferences-fields" disabled={saving}>
            <div className="reminders">
              <div className="preferences-subhead">
                <button
                  type="button"
                  className="text-action add-action"
                  aria-label="Adicionar horário de estudo"
                  onClick={() => addReminder('study')}
                >
                  Horário de estudo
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

              {!draft.reminders.length ? (
                <p className="muted empty-reminders">Sem lembretes configurados.</p>
              ) : (
                draft.reminders.map((reminder) => (
                  <fieldset className="reminder" key={reminder.id}>
                    <legend>{reminderLabel(reminder.kind)}</legend>
                    <div className="reminder-topline">
                      <label className="reminder-enabled">
                        <input
                          type="checkbox"
                          checked={reminder.enabled}
                          aria-label={`Ativar lembrete de ${reminderLabel(reminder.kind)}`}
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
                      <button
                        type="button"
                        className="remove-reminder"
                        aria-label={`Remover lembrete de ${reminderLabel(reminder.kind)}`}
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
                      aria-label={`Dias do lembrete de ${reminderLabel(reminder.kind)}`}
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
                    {!reminder.weekdays.length && <p className="preference-error">Escolha ao menos um dia.</p>}
                  </fieldset>
                ))
              )}
            </div>

            <div className="startup-options">
              <h4>Inicialização e bandeja</h4>
              <label className="startup-toggle">
                <input
                  type="checkbox"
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
                      update((current) => ({ ...current, startup: event.target.value as PreferencesState['startup'] }))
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
          </fieldset>

          {error && (
            <p role="alert" className="preference-error">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="preference-status">
              {message}
            </p>
          )}
          <div className="preferences-actions">
            <span className="muted" aria-live="polite">
              {changed ? 'Alterações não salvas' : ''}
            </span>
            <button
              type="button"
              className="primary"
              disabled={
                saving ||
                !changed ||
                draft.reminders.some((reminder) => !reminder.weekdays.length || !/^\d{2}:\d{2}$/.test(reminder.time))
              }
              onClick={() => void save()}
            >
              {saving ? 'Salvando…' : 'Salvar preferências'}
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
