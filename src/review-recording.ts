import { useEffect, useRef, useState } from 'react';

const maxDurationSeconds = 5 * 60;
const maxBytes = 8 * 1024 * 1024;
const preferredMimeTypes = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

type ReviewRecordingOptions = {
  onRecorded: (blob: Blob) => void;
  onError: (message: string) => void;
};

type ReviewRecordingStatus = 'idle' | 'requesting' | 'recording' | 'stopping';

type RecordingRun = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  chunks: Blob[];
  bytes: number;
  startedAt?: number;
  interval?: number;
  cancelled: boolean;
  stopRequested: boolean;
  error?: string;
};

function closeTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // A faixa pode já ter sido encerrada pelo navegador.
    }
  });
}

function microphoneError(error: unknown) {
  if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
    return 'Permita o acesso ao microfone para gravar a revisão.';
  }
  if (error instanceof DOMException && ['NotFoundError', 'DevicesNotFoundError'].includes(error.name)) {
    return 'Nenhum microfone foi encontrado.';
  }
  return 'Não foi possível acessar o microfone. Verifique as permissões e tente novamente.';
}

function supportedMimeType() {
  if (typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return preferredMimeTypes.find((type) => MediaRecorder.isTypeSupported(type));
}

export function useReviewRecording({ onRecorded, onError }: ReviewRecordingOptions) {
  const [status, setStatus] = useState<ReviewRecordingStatus>('idle');
  const [seconds, setSeconds] = useState(0);
  const activeRun = useRef<RecordingRun | undefined>(undefined);
  const mounted = useRef(true);
  const onRecordedRef = useRef(onRecorded);
  const onErrorRef = useRef(onError);

  onRecordedRef.current = onRecorded;
  onErrorRef.current = onError;

  function isCurrent(run: RecordingRun) {
    return mounted.current && activeRun.current === run && !run.cancelled;
  }

  function release(run: RecordingRun) {
    if (run.interval !== undefined) window.clearInterval(run.interval);
    run.interval = undefined;
    if (run.recorder) {
      run.recorder.ondataavailable = null;
      run.recorder.onstop = null;
      run.recorder.onerror = null;
    }
    closeTracks(run.stream);
    run.stream = undefined;
  }

  function reset(run: RecordingRun) {
    if (activeRun.current !== run) return;
    release(run);
    activeRun.current = undefined;
    setStatus('idle');
  }

  function fail(run: RecordingRun, message: string) {
    if (!isCurrent(run)) return;
    run.cancelled = true;
    reset(run);
    setSeconds(0);
    onErrorRef.current(message);
  }

  function finish(run: RecordingRun) {
    if (!isCurrent(run)) {
      release(run);
      return;
    }

    release(run);
    activeRun.current = undefined;
    setStatus('idle');
    if (run.startedAt !== undefined) {
      setSeconds(Math.min(maxDurationSeconds, Math.floor((performance.now() - run.startedAt) / 1000)));
    }

    if (run.error) {
      setSeconds(0);
      onErrorRef.current(run.error);
      return;
    }

    const recorder = run.recorder;
    const type = recorder?.mimeType || run.chunks.find((chunk) => chunk.type)?.type || '';
    const blob = new Blob(run.chunks, { type });
    if (blob.size === 0) {
      setSeconds(0);
      onErrorRef.current('A gravação não gerou áudio. Tente novamente.');
      return;
    }
    onRecordedRef.current(blob);
  }

  function requestStop(run: RecordingRun) {
    if (!isCurrent(run) || run.stopRequested) return;
    if (!run.recorder) {
      cancel();
      return;
    }
    run.stopRequested = true;
    setStatus('stopping');
    const recorder = run.recorder;
    if (recorder.state === 'inactive') return;
    try {
      recorder.stop();
    } catch {
      fail(run, 'Não foi possível encerrar a gravação. Tente novamente.');
    }
  }

  function cancel() {
    const run = activeRun.current;
    if (run) {
      run.cancelled = true;
      const recorder = run.recorder;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // As faixas também são encerradas abaixo.
          }
        }
      }
      release(run);
      activeRun.current = undefined;
    }
    if (mounted.current) {
      setStatus('idle');
      setSeconds(0);
    }
  }

  async function start() {
    if (activeRun.current || !mounted.current) return;
    const run: RecordingRun = {
      chunks: [],
      bytes: 0,
      cancelled: false,
      stopRequested: false,
    };
    activeRun.current = run;
    setStatus('requesting');
    setSeconds(0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      fail(run, 'A gravação de áudio não está disponível neste dispositivo.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (error) {
      fail(run, microphoneError(error));
      return;
    }

    if (!isCurrent(run)) {
      closeTracks(stream);
      return;
    }
    run.stream = stream;

    try {
      const mimeType = supportedMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      run.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (!isCurrent(run) || event.data.size === 0) return;
        if (run.bytes + event.data.size > maxBytes) {
          run.error = 'O áudio passou do limite de 8 MiB. Grave um trecho mais curto.';
          requestStop(run);
          return;
        }
        run.chunks.push(event.data);
        run.bytes += event.data.size;
      };
      recorder.onstop = () => finish(run);
      recorder.onerror = () => {
        run.error = 'Não foi possível gravar o áudio. Tente novamente.';
        requestStop(run);
      };
      run.startedAt = performance.now();
      recorder.start(1000);
      setStatus('recording');
      run.interval = window.setInterval(() => {
        if (!isCurrent(run) || run.startedAt === undefined) return;
        const elapsed = Math.min(maxDurationSeconds, Math.floor((performance.now() - run.startedAt) / 1000));
        setSeconds(elapsed);
        if (elapsed >= maxDurationSeconds) requestStop(run);
      }, 250);
    } catch {
      fail(run, 'Não foi possível iniciar a gravação. Verifique o microfone e tente novamente.');
    }
  }

  function stop() {
    const run = activeRun.current;
    if (run) requestStop(run);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancel();
    };
  }, []);

  return { status, seconds, start, stop, cancel };
}
