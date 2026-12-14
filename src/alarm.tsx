import { useEffect, useRef, useState } from 'react';

type Alarm = [title: string, body: string, seconds: number];

function ring(context: AudioContext) {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (const [start, hz] of [
    [0, 740],
    [0.2, 988],
    [0.55, 740],
    [0.75, 988],
  ]) {
    for (let i = 0; i < context.sampleRate * 0.16; i++) {
      const time = i / context.sampleRate;
      const envelope = Math.min(1, time * 100, (0.16 - time) * 30);
      samples[Math.floor(start * context.sampleRate) + i] = 0.28 * envelope * Math.sin(2 * Math.PI * hz * time);
    }
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(context.destination);
  source.start();
}

export function AlarmDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [silent, setSilent] = useState(false);
  const active = alarms.length > 0;

  useEffect(() => {
    const listener = window.__TAURI__?.event.listen<Alarm>('alarm', ({ payload }) =>
      setAlarms((current) => [...current, payload]),
    );
    return () => {
      void listener?.then((remove) => remove());
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const element = dialog.current!;
    element.showModal();
    let audio: AudioContext | undefined;
    try {
      audio = new AudioContext();
      ring(audio);
      void audio.resume().catch(() => setSilent(true));
    } catch {
      setSilent(true);
    }
    return () => {
      element.close();
      void audio?.close();
    };
  }, [active]);

  useEffect(() => {
    const seconds = alarms.at(-1)?.[2];
    if (!seconds) return;
    const timer = window.setTimeout(() => setAlarms([]), seconds * 1000);
    return () => clearTimeout(timer);
  }, [alarms]);

  function stop() {
    setAlarms([]);
    setSilent(false);
  }
  return (
    <dialog className="desk-editor alarm" ref={dialog} onCancel={stop} aria-labelledby="alarm-title">
      <h2 id="alarm-title">Despertador</h2>
      <div aria-live="polite">
        {alarms.map(([title, body], index) => (
          <p key={index}>
            <strong>{title}</strong>
            {body}
          </p>
        ))}
      </div>
      {silent && <p role="alert">Não foi possível reproduzir o som.</p>}
      <button type="button" className="primary" onClick={stop}>
        Desligar despertador
      </button>
    </dialog>
  );
}
