import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Download, Mic, Square, Trash2, Upload, X } from 'lucide-react';
import { track } from '../analytics';
import { ToolNav } from '../components/ToolNav';
import { WhisperClient, type Compute, type Segment } from './client';
import { LANGS, MODELS, MODEL_ORDER, cachedModels, type ModelId } from './models';
import { Recorder, decodeTo16k } from './audio';
import { LivePreview, type LiveState } from './live';
import { store, newId, type Output, type Recording } from './store';
import { clock, cleanText, defaultName, download, extFor, toSrt, toTxt } from './format';

// One engine per page, outside React so StrictMode doesn't start it twice.
const client = new WhisperClient();

type Kind = 'transcript' | 'translation';
type Job = { recId: string; kind: Kind };
type Running = Job & { progress: number; segments: Segment[]; startedAt: number };

type Settings = {
  model: ModelId;
  lang: string;
  compute: Compute;
  live: boolean;
  autoTranscribe: boolean;
  autoTranslate: boolean;
};

const DEFAULTS: Settings = { model: 'small.en', lang: 'auto', compute: 'auto', live: true, autoTranscribe: true, autoTranslate: false };

function useSettings() {
  const [s, setS] = useState<Settings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('whisper-settings') || '{}');
      const merged = { ...DEFAULTS, ...saved };
      if (!['auto', 'gpu', 'cpu'].includes(merged.compute)) merged.compute = 'auto';
      delete merged.gpu;
      return merged.model in MODELS ? merged : DEFAULTS;
    } catch {
      return DEFAULTS;
    }
  });
  const update = useCallback((p: Partial<Settings>) => {
    setS((prev) => {
      const next = { ...prev, ...p };
      localStorage.setItem('whisper-settings', JSON.stringify(next));
      return next;
    });
  }, []);
  return [s, update] as const;
}

export function WhisperApp() {
  const engine = useSyncExternalStore(client.subscribe, client.getState);
  const [settings, update] = useSettings();
  const [cached, setCached] = useState<Set<ModelId>>(new Set());
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [queue, setQueue] = useState<Job[]>([]);
  const [running, setRunning] = useState<Running | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);

  // recording
  const recRef = useRef<Recorder | null>(null);
  const liveRef = useRef<LivePreview | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState<LiveState | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const pcmCache = useRef(new Map<string, Float32Array>());

  const model = MODELS[settings.model];
  const lang = model.multilingual ? settings.lang : 'en';
  const canTranslate = model.translates;

  useEffect(() => {
    store.list().then(setRecordings);
  }, []);
  useEffect(() => {
    cachedModels().then(setCached);
  }, [engine.model]);

  // ── recording ────────────────────────────────────────────
  async function startRecording() {
    setMicError(null);
    const rec = new Recorder();
    try {
      await rec.start();
    } catch (e) {
      setMicError(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone permission was denied.' : String(e));
      return;
    }
    recRef.current = rec;
    track('whisper_recording_started', { live_preview: settings.live });
    setRecording(true);
    setRecSeconds(0);
    if (settings.live) {
      const lp = new LivePreview(client, () => ({ lang, translate: false }));
      lp.onChange = () => setLive(lp.state);
      liveRef.current = lp;
      setLive(lp.state);
      rec.onPcm = (pcm) => lp.push(pcm);
      // Load in the background; the preview starts once the model is ready.
      client.load(settings.model, settings.compute).catch(() => {});
    } else {
      setLive(null);
    }
  }

  async function stopRecording() {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    liveRef.current?.stop();
    setRecording(false);
    const { blob, pcm, duration } = await rec.stop();
    const r: Recording = { id: newId(), name: defaultName(), createdAt: Date.now(), duration, mime: blob.type, blob };
    pcmCache.current.set(r.id, pcm);
    await store.put(r);
    setRecordings((prev) => [r, ...prev]);
    setSelected(r.id);
    const jobs: Job[] = [];
    if (settings.autoTranscribe) jobs.push({ recId: r.id, kind: 'transcript' });
    if (settings.autoTranslate && canTranslate) jobs.push({ recId: r.id, kind: 'translation' });
    if (jobs.length) setQueue((q) => [...q, ...jobs]);
  }

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      setRecSeconds(recRef.current?.seconds ?? 0);
      setLevel(recRef.current?.level ?? 0);
    }, 100);
    return () => clearInterval(id);
  }, [recording]);

  async function openFile(f: File) {
    const r: Recording = {
      id: newId(),
      name: f.name.replace(/\.[^.]+$/, ''),
      createdAt: Date.now(),
      duration: 0,
      mime: f.type || 'audio/*',
      blob: f,
    };
    try {
      const pcm = await decodeTo16k(f);
      r.duration = pcm.length / 16000;
      pcmCache.current.set(r.id, pcm);
    } catch {
      setJobError(`Couldn't decode ${f.name}; the browser doesn't support that format.`);
      return;
    }
    await store.put(r);
    track('whisper_file_opened', { seconds: Math.round(r.duration) });
    setRecordings((prev) => [r, ...prev]);
    setSelected(r.id);
  }

  // ── jobs: one at a time, never while recording ───────────
  useEffect(() => {
    if (running || recording || !queue.length) return;
    const [job, ...rest] = queue;
    setQueue(rest);
    const rec = recordings.find((r) => r.id === job.recId);
    if (!rec) return;
    const run: Running = { ...job, progress: 0, segments: [], startedAt: performance.now() };
    setRunning(run);
    setJobError(null);
    (async () => {
      try {
        await client.load(settings.model, settings.compute);
        let pcm = pcmCache.current.get(rec.id);
        if (!pcm) {
          pcm = await decodeTo16k(rec.blob);
          pcmCache.current.set(rec.id, pcm);
        }
        const res = await client.transcribe(
          pcm,
          { lang, translate: job.kind === 'translation' },
          (p) => setRunning((cur) => (cur ? { ...cur, progress: p } : cur)),
          (seg) => setRunning((cur) => (cur ? { ...cur, segments: [...cur.segments, seg] } : cur)),
        );
        const out: Output = {
          model: settings.model,
          lang: res.lang,
          segments: res.segments,
          at: Date.now(),
          ms: Math.round(performance.now() - run.startedAt),
          gpu: client.onGpu,
        };
        track('whisper_finished', {
          kind: job.kind,
          model: settings.model,
          gpu: out.gpu,
          audio_seconds: Math.round(pcm.length / 16000),
          took_seconds: Math.round(out.ms / 1000),
        });
        const latest = (await store.list()).find((r) => r.id === rec.id) ?? rec;
        const updated = { ...latest, [job.kind]: out };
        await store.put(updated);
        setRecordings((prev) => prev.map((r) => (r.id === rec.id ? updated : r)));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg !== 'cancelled') {
          setJobError(msg);
          track('whisper_failed', { kind: job.kind, model: settings.model }); // the message could name a file
        }
      } finally {
        setRunning(null);
      }
    })();
  }, [queue, running, recording, recordings, settings.model, settings.compute, lang]);

  function enqueue(recId: string, kind: Kind) {
    setQueue((q) => (q.some((j) => j.recId === recId && j.kind === kind) ? q : [...q, { recId, kind }]));
  }

  async function remove(id: string) {
    await store.remove(id);
    pcmCache.current.delete(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
    setQueue((q) => q.filter((j) => j.recId !== id));
    if (selected === id) setSelected(null);
  }

  async function rename(id: string, name: string) {
    const r = recordings.find((x) => x.id === id);
    if (!r || !name.trim() || name === r.name) return;
    const updated = { ...r, name: name.trim() };
    await store.put(updated);
    setRecordings((prev) => prev.map((x) => (x.id === id ? updated : x)));
  }

  const sel = recordings.find((r) => r.id === selected) ?? null;
  const engineBusy = engine.status === 'downloading' || engine.status === 'loading' || engine.status === 'starting';
  const lockModel = recording || !!running || engineBusy;

  return (
    <div className="page">
      <ToolNav backTo="/tools/" backLabel="tools" />

      <header className="tool-head">
        <p className="hero-meta">~/whisper</p>
        <h1 className="tool-title">Record, transcribe and translate, in your browser</h1>
        <p className="hero-sub">
          whisper.cpp compiled to WebAssembly, on your GPU when the browser allows it. Recordings and models stay on
          this machine.
        </p>
      </header>

      <Settings
        settings={settings}
        update={update}
        cached={cached}
        locked={lockModel}
        engine={engine}
        onGpu={client.onGpu}
      />

      {/* ── recorder ───────────────────────────────── */}
      <div className="terminal wh-term" aria-label="Recorder">
        <div className="term-head">
          <span className="term-dots" aria-hidden><i /><i /><i /></span>
          <span>rec · mic</span>
          <span className="wh-state">
            <span className={`wh-meter${recording ? ' on' : ''}`} aria-hidden>
              <i style={{ transform: `scaleX(${recording ? Math.max(0.04, Math.min(1, level * 3)) : 0})` }} />
            </span>
            <span className={`wh-dot ${recording ? 'listening' : 'idle'}`} aria-hidden />
            {recording ? `recording ${clock(recSeconds)}` : 'idle'}
          </span>
        </div>
        <div className="term-body wh-body wh-live" aria-live="polite">
          {micError && <div className="wh-err">{micError}</div>}
          {!micError && !recording && !live?.lines.length && (
            <div className="out">
              Press record and talk. {settings.autoTranscribe ? 'When you stop, the whole recording is transcribed.' : 'Recordings are saved below; transcribe them whenever you like.'}
            </div>
          )}
          {recording && !settings.live && <div className="out">Recording. Live preview is off.</div>}
          {recording && settings.live && !live?.lines.length && !live?.partial && (
            <div className="out">
              {engine.status === 'ready' || engine.status === 'busy'
                ? 'Listening. Say something.'
                : engine.status === 'downloading'
                  ? `Loading ${model.label} for the preview… ${Math.round(engine.download * 100)}% (still recording)`
                  : 'Starting the engine for the preview… (still recording)'}
            </div>
          )}
          {live?.lines.map((l, i) => (
            <div className="wh-line" key={i}>
              <span className="wh-t">{clock(l.t)}</span>
              <span>{l.text}</span>
            </div>
          ))}
          {live && (live.partial || recording) && settings.live && (
            <div className="wh-line partial">
              <span className="wh-t" />
              <span>
                {live.partial}
                {recording && <span className="cur" aria-hidden />}
              </span>
            </div>
          )}
        </div>
        <div className="wh-recbar">
          <button
            type="button"
            className={`btn-primary wh-recbtn${recording ? ' stop' : ''}`}
            onClick={recording ? stopRecording : startRecording}
          >
            {recording ? <Square size={14} strokeWidth={2} /> : <Mic size={15} strokeWidth={1.75} />}
            {recording ? 'Stop' : 'Record'}
          </button>
          <label className="btn-text wh-file">
            <Upload size={14} strokeWidth={1.5} />
            Open audio file
            <input
              type="file"
              accept="audio/*,video/*"
              disabled={recording}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) openFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <span className="wh-opts">
            <Toggle label="live preview" checked={settings.live} disabled={recording} onChange={(v) => update({ live: v })} />
            <Toggle label="then transcribe" checked={settings.autoTranscribe} onChange={(v) => update({ autoTranscribe: v })} />
            <Toggle
              label="then translate"
              checked={settings.autoTranslate && canTranslate}
              disabled={!canTranslate}
              title={canTranslate ? undefined : 'Translation needs large-v3'}
              onChange={(v) => update({ autoTranslate: v })}
            />
          </span>
        </div>
      </div>

      {/* ── recordings ─────────────────────────────── */}
      <div className="section-header wh-section">
        <h2 className="section-tag">Recordings</h2>
        <span className="section-rule" />
        <span className="section-hint">{recordings.length ? `${recordings.length} in this browser` : 'none yet'}</span>
      </div>

      {jobError && (
        <div className="wh-err wh-banner">
          {jobError}
          <button type="button" aria-label="Dismiss" onClick={() => setJobError(null)}><X size={14} /></button>
        </div>
      )}

      {recordings.length === 0 && (
        <p className="wh-empty">Nothing recorded yet. Recordings stay in this browser until you delete them.</p>
      )}

      {recordings.length > 0 && (
        <div className="wh-lib">
          <ul className="wh-list">
            {recordings.map((r) => {
              const job = running?.recId === r.id ? running : null;
              const queued = queue.filter((j) => j.recId === r.id).length;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    className={`wh-item${selected === r.id ? ' active' : ''}`}
                    onClick={() => setSelected(r.id)}
                  >
                    <span className="wh-item-name">{r.name}</span>
                    <span className="wh-item-meta">
                      {[clock(r.duration), r.transcript && 'transcript', r.translation && 'translation']
                        .filter(Boolean)
                        .join(' · ')}
                      {job && (
                        <span className="wh-busy">
                          {job.kind === 'translation' ? 'translating' : 'transcribing'}
                          {job.progress > 0 ? ` ${Math.round(job.progress * 100)}%` : '…'}
                        </span>
                      )}
                      {!job && queued > 0 && <span className="wh-busy">queued</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {sel ? (
            <Detail
              key={sel.id}
              rec={sel}
              running={running?.recId === sel.id ? running : null}
              queued={queue.filter((j) => j.recId === sel.id).map((j) => j.kind)}
              canTranslate={canTranslate}
              recording={recording}
              modelLabel={model.label}
              onRun={(k) => enqueue(sel.id, k)}
              onCancel={() => client.cancel(settings.compute)}
              onDelete={() => remove(sel.id)}
              onRename={(n) => rename(sel.id, n)}
            />
          ) : (
            <div className="wh-detail wh-empty">Select a recording</div>
          )}
        </div>
      )}

      <p className="wh-note">
        Models come from{' '}
        <a href="https://huggingface.co/ggerganov/whisper.cpp" target="_blank" rel="noreferrer">
          ggerganov/whisper.cpp
        </a>{' '}
        and are cached after the first download. The GPU path uses WebGPU in Chromium-based browsers on desktop;
        Firefox and Safari run on the CPU. Translation is into English and needs large-v3.
      </p>
    </div>
  );
}

// ── settings bar ─────────────────────────────────────────
function Settings({
  settings,
  update,
  cached,
  locked,
  engine,
  onGpu,
}: {
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  cached: Set<ModelId>;
  locked: boolean;
  engine: ReturnType<typeof client.getState>;
  onGpu: boolean;
}) {
  const m = MODELS[settings.model];
  const gpuOk = engine.gpuAvailable;

  let compute = '';
  if (engine.model) {
    compute = onGpu
      ? `${MODELS[engine.model].label} on GPU${engine.gpuName ? ` · ${engine.gpuName}` : ''}`
      : `${MODELS[engine.model].label} on CPU · ${Math.min(8, navigator.hardwareConcurrency || 4)} threads${
          engine.variant === 'gpu' ? ' (GPU init failed, fell back)' : settings.compute === 'auto' && engine.gpuNote ? ` · ${engine.gpuNote}` : ''
        }`;
  } else if (engine.status === 'downloading') compute = `downloading ${m.label} ${Math.round(engine.download * 100)}%`;
  else if (engine.status === 'loading') compute = `loading ${m.label}…`;
  else if (engine.status === 'starting') compute = 'starting engine…';
  else if (engine.status === 'error') compute = engine.error ?? 'error';
  else compute = 'model loads on first use';

  return (
    <section className="wh-settings" aria-label="Settings">
      <div className="wh-row">
        <span className="wh-k">model</span>
        <div className="wh-models" role="radiogroup" aria-label="Model">
          {MODEL_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.model === id}
              className={`wh-btn${settings.model === id ? ' active' : ''}`}
              disabled={locked}
              onClick={() =>
                update(
                  id === 'large-v3' && settings.lang === 'auto'
                    ? { model: id, lang: 'ne' } // the Nepali/English meeting recipe
                    : { model: id },
                )
              }
            >
              {MODELS[id].label}
              <span className="n">{cached.has(id) ? 'cached' : `${MODELS[id].mb} MB`}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="wh-row">
        <span className="wh-k">language</span>
        {m.multilingual ? (
          <select className="select" value={settings.lang} disabled={locked} onChange={(e) => update({ lang: e.target.value })}>
            {LANGS.map(([v, n]) => (
              <option key={v} value={v}>{n}</option>
            ))}
          </select>
        ) : (
          <span className="wh-v">English only</span>
        )}
        <span className="wh-k wh-k2">compute</span>
        <div className="seg" role="radiogroup" aria-label="Compute">
          {(['auto', 'gpu', 'cpu'] as Compute[]).map((c) => {
            const noGpu = c === 'gpu' && gpuOk === false;
            const title =
              c === 'auto'
                ? engine.gpuNote ?? (gpuOk ? 'GPU when available' : 'CPU: no WebGPU + JSPI in this browser')
                : noGpu
                  ? 'This browser has no WebGPU + JSPI; use a Chromium-based browser on desktop'
                  : c === 'gpu' && engine.gpuNote
                    ? `Experimental here: ${engine.gpuNote}`
                    : undefined;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={settings.compute === c}
                className={settings.compute === c ? 'active' : ''}
                disabled={locked || noGpu}
                title={title}
                onClick={() => update({ compute: c })}
              >
                {c === 'auto' ? 'Auto' : c.toUpperCase()}
              </button>
            );
          })}
        </div>
      </div>
      {(engine.status === 'downloading' || engine.status === 'loading') && (
        <div className="wh-progress" role="progressbar" aria-valuenow={Math.round(engine.download * 100)} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ transform: `scaleX(${engine.download})` }} />
        </div>
      )}
      <p className="wh-hint">
        {m.label}: {m.hint}
        <span className="wh-sep" aria-hidden> · </span>
        <span className={engine.status === 'error' ? 'wh-hint-err' : undefined}>{compute}</span>
      </p>
    </section>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label className={`wh-toggle${disabled ? ' off' : ''}`} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ── one recording ────────────────────────────────────────
function Detail({
  rec,
  running,
  queued,
  canTranslate,
  recording,
  modelLabel,
  onRun,
  onCancel,
  onDelete,
  onRename,
}: {
  rec: Recording;
  running: Running | null;
  queued: Kind[];
  canTranslate: boolean;
  recording: boolean;
  modelLabel: string;
  onRun: (k: Kind) => void;
  onCancel: () => void;
  onDelete: () => void;
  onRename: (name: string) => void;
}) {
  const [tab, setTab] = useState<Kind>(rec.transcript || !rec.translation ? 'transcript' : 'translation');
  const [url, setUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [, tick] = useState(0);

  // Re-render every second while a job runs, for the elapsed clock.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [!!running]);

  useEffect(() => {
    const u = URL.createObjectURL(rec.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [rec.blob]);

  useEffect(() => {
    if (running) setTab(running.kind);
  }, [running?.kind]);

  const out: Output | undefined = rec[tab];
  const live = running?.kind === tab ? running : null;
  const segs = live ? live.segments : out?.segments ?? [];
  const base = rec.name.replace(/[^\w\- ]+/g, '').trim() || 'recording';
  const busyHere = !!running || queued.length > 0;

  function save(as: 'txt' | 'srt') {
    if (!out) return;
    if (as === 'txt') download(`${base}.${tab}.txt`, toTxt(out.segments));
    else download(`${base}.${tab}.srt`, toSrt(out.segments), 'application/x-subrip');
    track('whisper_exported', { as, kind: tab });
  }

  return (
    <div className="wh-detail">
      <div className="wh-detail-head">
        <input
          className="wh-name"
          defaultValue={rec.name}
          aria-label="Recording name"
          onBlur={(e) => onRename(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <span className="wh-item-meta">
          {new Date(rec.createdAt).toLocaleString()} · {clock(rec.duration)}
        </span>
      </div>
      {url && <audio className="wh-audio" controls src={url} preload="metadata" />}

      <div className="wh-actions-row">
        <button type="button" className="wh-btn" disabled={busyHere || recording} onClick={() => onRun('transcript')}>
          {rec.transcript ? 'Re-transcribe' : 'Transcribe'}
          <span className="n">{modelLabel}</span>
        </button>
        <button
          type="button"
          className="wh-btn"
          disabled={busyHere || recording || !canTranslate}
          title={canTranslate ? undefined : 'Pick large-v3 to translate'}
          onClick={() => onRun('translation')}
        >
          {rec.translation ? 'Re-translate' : 'Translate to English'}
          {!canTranslate && <span className="n">needs large-v3</span>}
        </button>
        <span className="wh-spacer" />
        <button type="button" className="btn-text" onClick={() => download(`${base}.${extFor(rec.mime)}`, rec.blob)}>
          <Download size={14} strokeWidth={1.5} /> audio
        </button>
        {confirmDelete ? (
          <span className="wh-confirm">
            delete?
            <button type="button" className="btn-text" onClick={onDelete}>yes</button>
            <button type="button" className="btn-text" onClick={() => setConfirmDelete(false)}>no</button>
          </span>
        ) : (
          <button type="button" className="btn-text" disabled={!!running} onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} strokeWidth={1.5} /> delete
          </button>
        )}
      </div>

      <div className="terminal wh-out">
        <div className="term-head wh-tabs">
          {(['transcript', 'translation'] as Kind[]).map((k) => (
            <button key={k} type="button" className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              {k}
              {rec[k] && <Check size={12} strokeWidth={2} />}
            </button>
          ))}
          <span className="wh-state">
            {live ? (
              <>
                {/* whisper reports progress per 30 s window, so short clips sit at 0 until done */}
                {live.progress > 0 ? `${Math.round(live.progress * 100)}% · ` : 'working · '}
                {clock((performance.now() - live.startedAt) / 1000)}
                <button type="button" className="pane-btn" onClick={onCancel}>cancel</button>
              </>
            ) : out ? (
              `${MODELS[out.model]?.label ?? out.model} · ${out.lang} · ${out.gpu ? 'GPU' : 'CPU'} · ${(out.ms / 1000).toFixed(1)} s`
            ) : queued.includes(tab) ? (
              'queued'
            ) : null}
          </span>
        </div>
        {live && (
          <div className="wh-progress flat">
            <i style={{ transform: `scaleX(${live.progress})` }} />
          </div>
        )}
        <div className="term-body wh-body">
          {!segs.length && (
            <div className="out">
              {live
                ? 'Working… text appears here as each part is done.'
                : tab === 'translation'
                  ? canTranslate
                    ? 'Not translated yet'
                    : 'Not translated yet. Translation needs large-v3'
                  : 'Not transcribed yet'}
            </div>
          )}
          {segs.map((s, i) => {
            const text = cleanText(s.text);
            return text ? (
              <div className="wh-line" key={i}>
                <span className="wh-t">{clock(s.t0)}</span>
                <span>{text}</span>
              </div>
            ) : null;
          })}
        </div>
        {out && !live && (
          <div className="wh-foot">
            <span>{out.segments.length} segments</span>
            <span className="pane-actions">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(toTxt(out.segments));
                  track('whisper_exported', { as: 'copy', kind: tab });
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                }}
              >
                {copied ? <Check size={13} strokeWidth={1.5} /> : <Copy size={13} strokeWidth={1.5} />}
                {copied ? 'copied' : 'copy'}
              </button>
              <button type="button" onClick={() => save('txt')}>.txt</button>
              <button type="button" onClick={() => save('srt')}>.srt</button>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
