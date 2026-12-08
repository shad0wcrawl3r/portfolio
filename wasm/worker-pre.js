// Prepended to whisper-{gpu,cpu}.js with --pre-js. The page starts that file as
// a Web Worker; this turns it into a small message-driven transcription worker.
// Emscripten's own pthread workers load the same file (named "em-pthread") and
// must be left alone.
//
// page → worker  {type:'load', model:ArrayBuffer, gpu:boolean}
//                {type:'transcribe', id, audio:Float32Array, lang, translate, live}
// worker → page  {type:'ready'} {type:'loaded', ok, devices}
//                {type:'progress', id, p} {type:'segment', id, t0, t1, text}
//                {type:'result', id, result} {type:'error', id?, message}
if (globalThis.name !== 'em-pthread' && typeof WorkerGlobalScope !== 'undefined') {
  // `Module` is already declared by Emscripten above this pre-js.
  let current = null; // id of the running transcribe, for progress/segment events
  let queue = Promise.resolve();
  const ready = new Promise((resolve) => (Module.onRuntimeInitialized = resolve));

  Module.print = (s) => console.debug('[whisper]', s);
  Module.printErr = (s) => console.debug('[whisper]', s);
  Module.onAbort = (what) => postMessage({ type: 'error', message: 'wasm aborted: ' + what });
  Module.onProgress = (p) => postMessage({ type: 'progress', id: current, p });
  Module.onSegment = (t0, t1, text) => postMessage({ type: 'segment', id: current, t0, t1, text });

  async function handle(msg) {
    await ready;
    if (msg.type === 'load') {
      try { Module.FS.unlink('/model.bin'); } catch (e) { /* first load */ }
      Module.FS.writeFile('/model.bin', new Uint8Array(msg.model));
      const ok = await Module.load('/model.bin', !!msg.gpu);
      // The file is in memory twice (MEMFS + whisper); whisper has its own copy now.
      try { Module.FS.unlink('/model.bin'); } catch (e) {}
      const devices = JSON.parse(await Module.devices());
      postMessage({ type: 'loaded', ok, devices });
    } else if (msg.type === 'transcribe') {
      current = msg.id;
      Module.set_audio(msg.audio);
      const json = await Module.transcribe(msg.lang, !!msg.translate, !!msg.live);
      current = null;
      const result = JSON.parse(json);
      if (result.error) postMessage({ type: 'error', id: msg.id, message: result.error });
      else postMessage({ type: 'result', id: msg.id, result });
    }
  }

  self.onmessage = (e) => {
    queue = queue
      .then(() => handle(e.data))
      .catch((err) => postMessage({ type: 'error', id: e.data && e.data.id, message: String((err && err.message) || err) }));
  };
  ready.then(() => postMessage({ type: 'ready' }));
}
