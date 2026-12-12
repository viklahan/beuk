/* BEUK:dictlocal — Device classification and capability checks for on-device dictation.
   Phone detection matches client/index.html beukErrDevice() (width <= 600 is a phone;
   tablets and desktops are eligible for on-device Whisper). */

export type DeviceKind = 'phone' | 'tablet' | 'desktop';

let deviceOverride: DeviceKind | null = null;
let supportOverride: boolean | null = null;

/** Matches client/index.html beukErrDevice(): min(screen.width, innerWidth) <= 600 is a phone. */
export function classifyDevice(): DeviceKind {
  if (deviceOverride !== null) return deviceOverride;
  if (typeof window === 'undefined') return 'desktop';
  try {
    const sw = window.screen && typeof window.screen.width === 'number' && window.screen.width > 0 ? window.screen.width : 9999;
    const iw = typeof window.innerWidth === 'number' && window.innerWidth > 0 ? window.innerWidth : 9999;
    const w = Math.min(sw, iw);
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (w <= 600) return 'phone';
    if (coarse && w <= 1280) return 'tablet';
    return 'desktop';
  } catch {
    return 'desktop';
  }
}

export function isPhoneDevice(): boolean {
  return classifyDevice() === 'phone';
}

/** True when this browser can run the on-device engine (desktop/tablet + WASM + Worker + AudioContext + getUserMedia). */
export function canRunLocalDictation(): boolean {
  if (supportOverride !== null) return supportOverride && !isPhoneDevice();
  if (isPhoneDevice()) return false;
  if (typeof window === 'undefined') return false;
  const hasWasm = typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
  const hasWorker = typeof Worker === 'function';
  const hasAudio = typeof AudioContext === 'function' || typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext === 'function';
  const hasMic = !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  return hasWasm && hasWorker && hasAudio && hasMic;
}

/** True when this browser is Safari < 26 without WebGPU (selects the non-asyncify ORT WASM build). */
export function isSafariBelow26WithoutWebGpu(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hasWebGpu = 'gpu' in navigator && !!(navigator as Navigator & { gpu?: unknown }).gpu;
  if (hasWebGpu) return false;
  const ua = navigator.userAgent || '';
  const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Firefox\//.test(ua);
  if (!isSafari) return false;
  const m = /Version\/(\d+)/.exec(ua);
  return m ? Number(m[1]) < 26 : false;
}

/** Tests only: override device class or capability probe. */
export function setDictationDeviceOverrides(opts: { device?: DeviceKind | null; supported?: boolean | null }): void {
  if ('device' in opts) deviceOverride = opts.device ?? null;
  if ('supported' in opts) supportOverride = opts.supported ?? null;
}
