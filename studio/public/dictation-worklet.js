/* BEUK:dictlocal — Same-origin AudioWorkletProcessor that downsamples microphone PCM
   to 16 kHz mono Float32 off the main thread. Served from /studio/dictation-worklet.js
   so script-src 'self' loads it with zero blob: URLs. */

const TARGET_RATE = 16000;
const FRAME_SAMPLES = 1600; // 100 ms at 16 kHz

class BeukDictationResampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this._ratio = sampleRate / TARGET_RATE;
    this._phase = 0;
    this._prev = 0;
    this._out = new Float32Array(FRAME_SAMPLES);
    this._outLen = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const ch0 = input[0];
    if (!ch0 || !ch0.length) return true;

    // Mix to mono if multi-channel
    const channels = input.length;
    const len = ch0.length;
    const mono = channels === 1 ? ch0 : new Float32Array(len);
    if (channels > 1) {
      for (let i = 0; i < len; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += input[c][i] || 0;
        mono[i] = sum / channels;
      }
    }

    if (Math.abs(this._ratio - 1) < 1e-6) {
      for (let i = 0; i < len; i++) {
        this._pushSample(mono[i]);
      }
    } else {
      let pos = this._phase;
      while (pos < len) {
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const s0 = idx === 0 ? (pos < 0 ? this._prev : mono[0]) : mono[idx];
        const s1 = idx + 1 < len ? mono[idx + 1] : mono[len - 1];
        this._pushSample(s0 + (s1 - s0) * frac);
        pos += this._ratio;
      }
      this._phase = pos - len;
      this._prev = mono[len - 1];
    }

    return true;
  }

  _pushSample(s) {
    this._out[this._outLen++] = s;
    if (this._outLen >= FRAME_SAMPLES) {
      const chunk = this._out;
      this.port.postMessage(chunk, [chunk.buffer]);
      this._out = new Float32Array(FRAME_SAMPLES);
      this._outLen = 0;
    }
  }
}

registerProcessor('beuk-dictation-resampler', BeukDictationResampler);
