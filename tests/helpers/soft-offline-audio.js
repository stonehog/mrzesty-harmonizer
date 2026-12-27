/**
 * Minimal OfflineAudioContext for Node WAV-bounce checks.
 * Supports the node types mixdown.js / kits.js / indianSynths.js actually create.
 */

function param(initial = 0) {
  const p = {
    value: initial,
    _events: [{ t: 0, v: initial, type: 'set' }],
    setValueAtTime(v, t) {
      p._events.push({ t, v, type: 'set' });
      p.value = v;
      return p;
    },
    linearRampToValueAtTime(v, t) {
      p._events.push({ t, v, type: 'lin' });
      p.value = v;
      return p;
    },
    exponentialRampToValueAtTime(v, t) {
      p._events.push({ t, v: Math.max(1e-8, v), type: 'exp' });
      p.value = v;
      return p;
    },
    setTargetAtTime(v, t) {
      p._events.push({ t, v, type: 'set' });
      p.value = v;
      return p;
    },
    cancelScheduledValues() {
      return p;
    },
    setValueCurveAtTime() {
      return p;
    },
  };
  return p;
}

function valueAt(p, t) {
  const ev = p._events;
  let cur = ev[0];
  for (let i = 1; i < ev.length; i++) {
    const next = ev[i];
    if (t < next.t) {
      const span = Math.max(1e-9, next.t - cur.t);
      const a = (t - cur.t) / span;
      if (next.type === 'lin') return cur.v + (next.v - cur.v) * a;
      if (next.type === 'exp') return cur.v * Math.pow(next.v / Math.max(1e-8, cur.v), a);
      return cur.v;
    }
    cur = next;
  }
  return cur.v;
}

class SoftNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outs = [];
    this.gain = param(1);
    this.frequency = param(440);
    this.Q = param(1);
    this.detune = param(0);
    this.playbackRate = param(1);
    this.threshold = param(-24);
    this.knee = param(30);
    this.ratio = param(12);
    this.attack = param(0.003);
    this.release = param(0.25);
    this.delayTime = param(0);
    this.pan = param(0);
    this.type = 'sine';
    this.buffer = null;
    this.curve = null;
    this.oversample = 'none';
    this._start = 0;
    this._stop = Infinity;
    this._started = false;
  }
  connect(dest) {
    this.outs.push(dest);
    return dest;
  }
  disconnect() {
    this.outs = [];
  }
  start(t = 0) {
    this._start = t;
    this._started = true;
  }
  stop(t = 0) {
    this._stop = t;
  }
}

function makeBuffer(ch, len, sr) {
  const channels = Array.from({ length: ch }, () => new Float32Array(len));
  return {
    numberOfChannels: ch,
    length: len,
    sampleRate: sr,
    duration: len / sr,
    getChannelData: (i) => channels[i] || channels[0],
  };
}

function oscSample(type, phase) {
  const x = phase - Math.floor(phase);
  if (type === 'square') return x < 0.5 ? 1 : -1;
  if (type === 'sawtooth') return 2 * x - 1;
  if (type === 'triangle') return x < 0.5 ? 4 * x - 1 : 3 - 4 * x;
  return Math.sin(2 * Math.PI * x);
}

export function installSoftOfflineAudio() {
  globalThis.OfflineAudioContext = class SoftOfflineAudioContext {
    constructor(ch, len, sr) {
      this.numberOfChannels = ch;
      this.length = len;
      this.sampleRate = sr;
      this.currentTime = 0;
      this.destination = new SoftNode(this, 'dest');
      this._nodes = [this.destination];
    }
    _node(kind) {
      const n = new SoftNode(this, kind);
      this._nodes.push(n);
      return n;
    }
    createGain() {
      return this._node('gain');
    }
    createOscillator() {
      return this._node('osc');
    }
    createBufferSource() {
      return this._node('buf');
    }
    createBiquadFilter() {
      return this._node('filter');
    }
    createDynamicsCompressor() {
      return this._node('comp');
    }
    createConvolver() {
      return this._node('conv');
    }
    createDelay() {
      return this._node('delay');
    }
    createWaveShaper() {
      return this._node('shape');
    }
    createBuffer(ch, len, sr) {
      return makeBuffer(ch, len, sr);
    }
    async decodeAudioData() {
      return makeBuffer(1, 1, this.sampleRate);
    }
    async startRendering() {
      const sr = this.sampleRate;
      const n = this.length;
      const out = makeBuffer(1, n, sr);
      const dest = out.getChannelData(0);
      const nodes = this._nodes;

      // Render sources into a dry mono bus; gains/filters are approximated so the
      // bounce is finite and non-silent without a full DSP graph.
      for (const node of nodes) {
        if (node.kind === 'osc' && node._started) {
          const start = Math.max(0, Math.floor(node._start * sr));
          const stop = Math.min(n, Math.ceil(Math.min(node._stop, n / sr) * sr));
          let phase = 0;
          for (let i = start; i < stop; i++) {
            const t = i / sr;
            const f = Math.max(20, valueAt(node.frequency, t));
            dest[i] += oscSample(node.type, phase) * 0.08;
            phase += f / sr;
          }
        }
        if (node.kind === 'buf' && node._started && node.buffer) {
          const start = Math.max(0, Math.floor(node._start * sr));
          const data = node.buffer.getChannelData(0);
          const rate = Math.max(0.05, node.playbackRate.value || 1);
          const stop = Math.min(n, Math.ceil(Math.min(node._stop, n / sr) * sr));
          for (let i = start; i < stop; i++) {
            const srcI = (i - start) * rate;
            const i0 = Math.floor(srcI);
            if (i0 >= data.length) break;
            dest[i] += data[i0] * 0.35;
          }
        }
      }

      // Soft peak control so stacked synth hits stay under 1.0.
      let peak = 0;
      for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(dest[i]));
      if (peak > 0.98) {
        const s = 0.95 / peak;
        for (let i = 0; i < n; i++) dest[i] *= s;
      }
      return out;
    }
  };
}
