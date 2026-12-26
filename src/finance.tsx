import { useEffect, useState } from 'react';
import type { Day } from './study';

type Link = { path: string; enabled: boolean; selected: string[] };
type Service = { id: string; name: string; lesson: boolean };
export type Appointment = { day: Day; name: string; lesson: boolean; done: boolean; missed: boolean };

function useLink() {
  const [link, setLink] = useState<Link | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    window
      .__TAURI__!.core.invoke<Link | null>('finance_link')
      .then(setLink)
      .catch((reason) => {
        setError(String(reason));
        setLink(null);
      });
  }, []);
  return { link, setLink, error, setError };
}

export function FinanceSettings() {
  const { link, setLink, error, setError } = useLink();
  const [services, setServices] = useState<Service[]>();
  const [busy, setBusy] = useState(false);
  const source = link?.enabled ? link.path : null;
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!source) return;
    let current = true;
    setServices(undefined);
    window
      .__TAURI__!.core.invoke<Service[]>('finance_services')
      .then((items) => {
        if (current) setServices(items);
      })
      .catch((reason) => {
        if (current) setError(String(reason));
      });
    return () => {
      current = false;
    };
  }, [source, revision]);

  async function change(settings?: Pick<Link, 'enabled' | 'selected'>) {
    setBusy(true);
    try {
      const next = await window.__TAURI__!.core.invoke<Link | null>(
        settings ? 'update_finance' : 'choose_finance',
        settings,
      );
      if (next) {
        setError('');
        setLink(next);
        if (!settings) refresh((n) => n + 1);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="finance-title">
      <h3 id="finance-title">Finanças</h3>
      <label className="setting-row setting-option">
        <span>
          <strong>Sincronizar aulas e serviços</strong>
          <span className="muted finance-info">
            Traz as datas para o calendário e a presença nas aulas para Estudo. Valores e cobranças ficam lá.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          disabled={busy || link === undefined}
          checked={!!link?.enabled}
          onChange={(e) => void change(link ? { enabled: e.target.checked, selected: link.selected } : undefined)}
        />
      </label>
      {link?.enabled && (
        <>
          <div className="setting-row">
            <div className="muted finance-info" title={link.path}>
              {link.path}
            </div>
            <button className="text-action" type="button" disabled={busy} onClick={() => void change()}>
              Trocar base
            </button>
          </div>
          {services && (
            <fieldset className="finance-services" disabled={busy}>
              <legend>Mostrar no Horas</legend>
              {!services.length && <p className="muted">Nenhuma aula ou serviço nesta base.</p>}
              {services.map(({ id, name, lesson }) => (
                <label key={id} className="startup-toggle">
                  <input
                    type="checkbox"
                    checked={link.selected.includes(id)}
                    onChange={(e) =>
                      void change({
                        enabled: true,
                        selected: e.target.checked
                          ? [...link.selected, id]
                          : link.selected.filter((value) => value !== id),
                      })
                    }
                  />
                  {lesson ? 'Aula · ' : ''}
                  {name}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      {!link && (
        <small className="muted">Ao ativar, escolha o arquivo financas.sqlite na pasta dados do Finanças.</small>
      )}
      {error && (
        <p role="alert" className="preference-error">
          {error}
        </p>
      )}
    </section>
  );
}

export function useAppointments(start: Day, end: Day, visible: boolean) {
  const { link, error } = useLink();
  const available = !!link?.enabled && link.selected.length > 0;
  const enabled = available && visible;
  const [items, setItems] = useState<Appointment[]>();
  const [warning, setWarning] = useState('');
  useEffect(() => {
    setItems(undefined);
    setWarning('');
    if (!enabled) return;
    let current = true;
    let request = 0;
    function load() {
      const id = ++request;
      window
        .__TAURI__!.core.invoke<Appointment[]>('finance_events', { start, end })
        .then((data) => {
          if (current && id === request) {
            setItems(data);
            setWarning('');
          }
        })
        .catch((reason) => {
          if (current && id === request) {
            setItems(undefined);
            setWarning(String(reason));
          }
        });
    }
    load();
    window.addEventListener('focus', load);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
    };
  }, [enabled, start, end]);
  return { available, items: enabled ? items : undefined, warning: error || (enabled ? warning : '') };
}

export function appointmentLabel(item: Appointment) {
  return item.lesson ? 'Aula · ' + item.name : item.name;
}

export function appointmentStatus(item: Appointment) {
  if (item.missed) return 'Não aconteceu';
  if (item.lesson) return item.done ? 'Realizada' : 'Prevista';
  return item.done ? 'Realizado' : 'Previsto';
}
