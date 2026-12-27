/**
 * v0.5.13: production AudioWorklet hotfix. CAPTURE_WORKLET_SRC must stay self-contained
 * after Vite/esbuild minify, and MicCapture must fall back if the processor dies.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import {
  RENDER_QUANTUM,
  CAPTURE_GAP_FILL_MAX,
  CAPTURE_WORKLET_SRC,
  createCaptureClock,
  planCaptureQuantum,
  samplesForQuantum,
  runCaptureTimeline,
  MicCapture,
} from '../src/audio/recorder.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function workletSrcSlice(recorderSrc) {
  const start = recorderSrc.indexOf('export const CAPTURE_WORKLET_SRC');
  const end = recorderSrc.indexOf('const WORKLET_READY');
  assert.ok(start >= 0 && end > start, 'CAPTURE_WORKLET_SRC block present');
  return recorderSrc.slice(start, end);
}

function mockWorkletRuntime() {
  const posted = [];
  class AudioWorkletProcessor {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (d) => posted.push(d),
      };
    }
  }
  const sandbox = {
    AudioWorkletProcessor,
    registerProcessor: (name, cls) => {
      sandbox.registeredName = name;
      sandbox.Processor = cls;
    },
    currentFrame: 0,
    Float32Array,
  };
  vm.createContext(sandbox);
  return { sandbox, posted };
}

function instantiateCapture(src) {
  const runtime = mockWorkletRuntime();
  vm.runInContext(src, runtime.sandbox);
  assert.equal(runtime.sandbox.registeredName, 'mrzesty-capture');
  assert.equal(typeof runtime.sandbox.Processor, 'function');
  const proc = new runtime.sandbox.Processor();
  return { ...runtime, proc };
}

function runQuanta(proc, sandbox, posted, steps) {
  for (const step of steps) {
    sandbox.currentFrame = step.frame;
    proc.process(step.inputs);
  }
  proc.port.onmessage({ data: 'stop' });
  const chunks = posted.filter((d) => d && d.chunk);
  let total = 0;
  for (const c of chunks) total += c.chunk.length;
  const joined = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    joined.set(c.chunk, o);
    o += c.chunk.length;
  }
  return { chunks, joined, total };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lookupBundleConst(bundle, name) {
  const re = new RegExp(`(?:^|[^\\w$])${escapeRegExp(name)}=([^,;]+)`);
  const m = bundle.match(re);
  assert.ok(m, 'minified const ' + name + ' not found in production bundle');
  return vm.runInNewContext(m[1]);
}

function extractWorkletFromBundle(bundle) {
  const marker = "registerProcessor('mrzesty-capture', MrZestyCapture);";
  const markerAt = bundle.indexOf(marker);
  assert.ok(markerAt >= 0, 'production bundle contains the capture worklet registerProcessor call');
  const start = bundle.lastIndexOf('const RENDER_QUANTUM', markerAt);
  assert.ok(start >= 0 && start < markerAt, 'production bundle contains the capture worklet source');
  let src = bundle.slice(start, markerAt + marker.length);
  assert.doesNotMatch(src, /\.toString\s*\(/, 'worklet string must not interpolate .toString()');
  src = src.replace(/\$\{([^}]+)\}/g, (_, expr) => {
    const name = expr.trim();
    assert.match(name, /^[A-Za-z_$][\w$]*$/, 'worklet interpolates only numeric constants, got ' + name);
    const value = lookupBundleConst(bundle, name);
    assert.equal(typeof value, 'number');
    return String(value);
  });
  return src;
}

function findProdBundle() {
  const dir = join(ROOT, 'dist', 'assets');
  const files = readdirSync(dir).filter((f) => /^index-.*\.js$/.test(f));
  assert.equal(files.length, 1, 'expected one production index bundle');
  return readFileSync(join(dir, files[0]), 'utf8');
}

function mockCaptureGraph() {
  const dest = { id: 'dest' };
  const connects = [];
  const node = (id) => ({
    id,
    connect(target) {
      connects.push([id, target && target.id]);
    },
    disconnect() {},
  });
  const ctx = {
    sampleRate: 8000,
    destination: dest,
    createGain() {
      const g = node('silent');
      g.gain = { value: 1 };
      return g;
    },
    createScriptProcessor() {
      const sp = node('scriptprocessor');
      sp.onaudioprocess = null;
      return sp;
    },
  };
  const sourceNode = node('mic');
  sourceNode.disconnect = () => {};
  return { ctx, sourceNode, connects };
}

// ---------------------------------------------------------------- source worklet

test('CAPTURE_WORKLET_SRC is self-contained plain source with no .toString() interpolation', () => {
  const rec = readFileSync(join(ROOT, 'src/audio/recorder.js'), 'utf8');
  const block = workletSrcSlice(rec);
  assert.doesNotMatch(block, /\.toString\s*\(/);
  assert.doesNotMatch(block, /\$\{\s*createCaptureClock/);
  assert.doesNotMatch(block, /\$\{\s*planCaptureQuantum/);
  assert.doesNotMatch(block, /\$\{\s*samplesForQuantum/);
  assert.match(CAPTURE_WORKLET_SRC, /function createCaptureClock\(/);
  assert.match(CAPTURE_WORKLET_SRC, /function planCaptureQuantum\(/);
  assert.match(CAPTURE_WORKLET_SRC, /function samplesForQuantum\(/);
  assert.match(CAPTURE_WORKLET_SRC, /class MrZestyCapture extends AudioWorkletProcessor/);
  assert.equal(CAPTURE_WORKLET_SRC.includes('${createCaptureClock'), false);
});

test('exported capture helpers stay intact and match the inlined worklet planner', () => {
  const clock = createCaptureClock();
  assert.deepEqual(clock, { firstFrame: -1, nextFrame: -1 });
  const plan = planCaptureQuantum(clock, 256, RENDER_QUANTUM);
  assert.equal(plan.firstFrame, 256);
  assert.equal(plan.take, RENDER_QUANTUM);
  const samples = samplesForQuantum(plan, new Float32Array(RENDER_QUANTUM).fill(0.3));
  assert.equal(samples.length, RENDER_QUANTUM);
  assert.equal(samples[0], 0.30000001192092896);

  const live = new Float32Array(RENDER_QUANTUM).fill(0.5);
  const timeline = runCaptureTimeline([
    { frame: 0, channel: live },
    { frame: RENDER_QUANTUM, channel: null },
    { frame: RENDER_QUANTUM * 3, channel: live },
  ]);
  assert.equal(timeline.samples.length, RENDER_QUANTUM * 4);
  assert.equal(timeline.samples[0], 0.5);
  assert.equal(timeline.samples[RENDER_QUANTUM], 0);
  assert.equal(timeline.samples[RENDER_QUANTUM * 3], 0.5);
  assert.equal(CAPTURE_GAP_FILL_MAX, 48000 * 5);
});

test('CAPTURE_WORKLET_SRC instantiates MrZestyCapture and posts normal, empty, and gapped quanta', () => {
  const { sandbox, posted, proc } = instantiateCapture(CAPTURE_WORKLET_SRC);
  const live = new Float32Array(RENDER_QUANTUM).fill(0.5);
  const later = new Float32Array(RENDER_QUANTUM).fill(0.25);

  const { chunks, joined, total } = runQuanta(proc, sandbox, posted, [
    { frame: 0, inputs: [[live]] },
    { frame: RENDER_QUANTUM, inputs: [[]] },
    { frame: RENDER_QUANTUM * 2, inputs: [[new Float32Array(0)]] },
    { frame: RENDER_QUANTUM * 5, inputs: [[later]] },
  ]);

  // 1 live + 2 empty + 2 skipped + 1 live = 6 quanta
  assert.equal(total, RENDER_QUANTUM * 6);
  assert.ok(chunks.length >= 1, 'worklet posted at least one chunk');
  assert.equal(chunks[0].frame, 0);
  assert.equal(joined[0], 0.5);
  assert.equal(joined[RENDER_QUANTUM], 0);
  assert.equal(joined[RENDER_QUANTUM * 2], 0);
  for (let i = RENDER_QUANTUM * 3; i < RENDER_QUANTUM * 5; i++) {
    assert.equal(joined[i], 0, 'gap at ' + i);
  }
  assert.equal(joined[RENDER_QUANTUM * 5], 0.25);
  assert.ok(posted.some((d) => d && d.done), 'stop flushes the processor');
});

test('CAPTURE_WORKLET_SRC also evaluates in a Function scope without ReferenceError', () => {
  let registered = null;
  class AudioWorkletProcessor {
    constructor() {
      this.port = { onmessage: null, postMessage() {} };
    }
  }
  const registerProcessor = (_name, cls) => {
    registered = cls;
  };
  const load = new Function(
    'AudioWorkletProcessor',
    'registerProcessor',
    'currentFrame',
    'Float32Array',
    CAPTURE_WORKLET_SRC + '\nreturn true;'
  );
  assert.equal(load(AudioWorkletProcessor, registerProcessor, 0, Float32Array), true);
  const proc = new registered();
  assert.equal(typeof proc.process, 'function');
  proc.process([[new Float32Array(RENDER_QUANTUM).fill(0.1)]]);
});

// ---------------------------------------------------------------- MicCapture fallback

test('MicCapture falls back to ScriptProcessor when AudioWorkletNode throws', () => {
  const prev = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = class {
    constructor() {
      throw new Error('worklet instantiate failed');
    }
  };
  try {
    const { ctx, sourceNode } = mockCaptureGraph();
    const cap = new MicCapture(ctx, sourceNode, { useWorklet: true });
    cap.start(1);
    assert.equal(cap.mode, 'scriptprocessor');
    assert.equal(cap.recording, true);
    cap.stop();
  } finally {
    if (prev === undefined) delete globalThis.AudioWorkletNode;
    else globalThis.AudioWorkletNode = prev;
  }
});

test('MicCapture onprocessorerror falls back so capture cannot hang', async () => {
  const prev = globalThis.AudioWorkletNode;
  let constructed = null;
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = { onmessage: null, postMessage() {} };
      this.onprocessorerror = null;
      constructed = this;
    }
    connect() {}
    disconnect() {}
  };
  try {
    const { ctx, sourceNode } = mockCaptureGraph();
    const cap = new MicCapture(ctx, sourceNode, { useWorklet: true });
    let filled = 0;
    cap.start(1, () => {
      filled += 1;
    });
    assert.equal(cap.mode, 'worklet');
    assert.equal(typeof constructed.onprocessorerror, 'function');
    constructed.onprocessorerror(new Event('processorerror'));
    assert.equal(cap.mode, 'scriptprocessor');
    assert.equal(cap.recording, true);
    // ScriptProcessor can still deliver audio and trip the max-length callback.
    const input = new Float32Array(4096).fill(0.2);
    cap._processor.onaudioprocess({
      inputBuffer: { getChannelData: () => input },
      playbackTime: 0,
    });
    cap._processor.onaudioprocess({
      inputBuffer: { getChannelData: () => input },
      playbackTime: 4096 / 8000,
    });
    assert.ok(cap._total > 0, 'fallback path captured samples');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(filled, 1, 'max-length callback still fires after fallback');
    cap.stop();
  } finally {
    if (prev === undefined) delete globalThis.AudioWorkletNode;
    else globalThis.AudioWorkletNode = prev;
  }
});

// ---------------------------------------------------------------- production bundle

test('production bundle worklet source has no .toString() interpolation and runs MrZestyCapture', () => {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
  const bundle = findProdBundle();
  const marker = "registerProcessor('mrzesty-capture', MrZestyCapture);";
  const markerAt = bundle.indexOf(marker);
  assert.ok(markerAt >= 0);
  const rawStart = bundle.lastIndexOf('const RENDER_QUANTUM', markerAt);
  const rawWorklet = bundle.slice(rawStart, markerAt + marker.length);
  assert.doesNotMatch(rawWorklet, /\$\{[^}]*\.toString\s*\(/);
  assert.doesNotMatch(rawWorklet, /function \$r\(/);
  assert.match(rawWorklet, /function createCaptureClock\(/);
  assert.match(rawWorklet, /createCaptureClock\(\)/);
  assert.match(rawWorklet, /planCaptureQuantum\(/);
  assert.match(rawWorklet, /samplesForQuantum\(/);

  const src = extractWorkletFromBundle(bundle);
  assert.match(src, /const RENDER_QUANTUM = 128/);
  assert.match(src, /const CAPTURE_GAP_FILL_MAX = 240000/);

  const { sandbox, posted, proc } = instantiateCapture(src);
  const live = new Float32Array(RENDER_QUANTUM).fill(0.4);
  const { joined, total, chunks } = runQuanta(proc, sandbox, posted, [
    { frame: 64, inputs: [[live]] },
    { frame: 64 + RENDER_QUANTUM, inputs: [[]] },
    { frame: 64 + RENDER_QUANTUM * 4, inputs: [[live]] },
  ]);
  assert.equal(total, RENDER_QUANTUM * 5);
  assert.ok(chunks.length >= 1);
  assert.equal(chunks[0].frame, 64);
  assert.equal(joined[0], 0.4000000059604645);
  assert.equal(joined[RENDER_QUANTUM], 0);
  assert.equal(joined[RENDER_QUANTUM * 4], 0.4000000059604645);
});

test('package version is 0.5.17', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.17');
});
