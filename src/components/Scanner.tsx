import { useEffect, useRef, useState } from 'preact/hooks';
import { BarcodeDetector as WasmBarcodeDetector } from 'barcode-detector/ponyfill';
import { Icon } from './Icon';

interface ScannerProps {
  onScan: (barcode: string) => void;
  placeholder?: string;
  feedback?: { type: 'success' | 'error'; message: string } | null;
  autoStartCamera?: boolean;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats: string[] }): BarcodeDetectorLike;
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

const TARGET_FORMATS = [
  'aztec',
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'data_matrix',
  'ean_13',
  'ean_8',
  'itf',
  'pdf417',
  'qr_code',
  'upc_a',
  'upc_e',
] as const;

let sharedAudioCtx: AudioContext | null = null;

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2400, now);
    gain.gain.setValueAtTime(1.0, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.11);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  } catch {
    // Abaikan jika audio diblokir browser
  }
}

export function Scanner({
  onScan,
  placeholder = 'Scan barcode atau ketik kode lalu Enter...',
  feedback,
  autoStartCamera = false,
}: ScannerProps) {
  const [code, setCode] = useState('');
  const [cameraActive, setCameraActive] = useState(autoStartCamera);
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);

  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const lastScannedRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const stopCameraRef = useRef<(() => void) | null>(null);

  const emitScan = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    const now = Date.now();
    if (lastScannedRef.current.code === cleaned && now - lastScannedRef.current.time < 1200) {
      return;
    }
    lastScannedRef.current = { code: cleaned, time: now };
    playScanBeep();
    onScan(cleaned);
  };

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    if (!code.trim()) return;
    lastScannedRef.current = { code: '', time: 0 };
    emitScan(code);
    setCode('');
    inputRef.current?.focus();
  };

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Abaikan jika perangkat menolak torch
    }
  };

  const cycleZoom = async () => {
    const track = trackRef.current;
    if (!track || !zoomRange) return;
    const candidates = [1, 1.5, 2].filter((z) => z >= zoomRange.min && z <= zoomRange.max);
    if (candidates.length <= 1) return;
    const idx = candidates.indexOf(zoomLevel);
    const next = candidates[(idx + 1) % candidates.length];
    try {
      await track.applyConstraints({
        advanced: [{ zoom: next } as MediaTrackConstraintSet],
      });
      setZoomLevel(next);
    } catch {
      // Abaikan jika perangkat menolak zoom
    }
  };

  useEffect(() => {
    if (!cameraActive) {
      stopCameraRef.current?.();
      stopCameraRef.current = null;
      trackRef.current = null;
      setTorchSupported(false);
      setTorchOn(false);
      setZoomRange(null);
      setZoomLevel(1);
      return;
    }

    let cancelled = false;
    setCameraError('');

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Kamera tidak didukung di browser ini.');
        setCameraActive(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        video.srcObject = stream;
        await video.play();

        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;

        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
            zoom?: { min: number; max: number };
            focusMode?: string[];
          };

          if (caps.focusMode?.includes('continuous')) {
            track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              })
              .catch(() => {});
          }

          if (caps.torch) {
            setTorchSupported(true);
          }

          if (caps.zoom && caps.zoom.max > 1) {
            setZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
            setZoomLevel(1);
          }
        }

        let detector: BarcodeDetectorLike;
        if (window.BarcodeDetector) {
          const supported = window.BarcodeDetector.getSupportedFormats
            ? await window.BarcodeDetector.getSupportedFormats()
            : [...TARGET_FORMATS];
          detector = new window.BarcodeDetector({ formats: supported });
        } else {
          detector = new WasmBarcodeDetector({ formats: [...TARGET_FORMATS] });
        }

        let rafId = 0;
        let busy = false;
        let pendingCode = '';
        let pendingTime = 0;
        const tick = async () => {
          if (cancelled) return;
          if (!busy && video.readyState >= 2) {
            busy = true;
            try {
              const results = await detector.detect(video);
              const val = results.length > 0 ? results[0].rawValue?.trim() : '';
              if (val) {
                const now = Date.now();
                // Wajib 2 frame berturut-turut membaca kode yang sama agar tidak salah baca 1 digit
                if (val === pendingCode && now - pendingTime < 600) {
                  pendingCode = '';
                  emitScan(val);
                } else {
                  pendingCode = val;
                  pendingTime = now;
                }
              }
            } catch {
              // Abaikan error frame tunggal
            } finally {
              busy = false;
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);

        stopCameraRef.current = () => {
          cancelAnimationFrame(rafId);
          stream.getTracks().forEach((t) => t.stop());
        };
      } catch {
        if (!cancelled) {
          setCameraError('Gagal membuka kamera. Pastikan izin kamera aktif.');
          setCameraActive(false);
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      stopCameraRef.current?.();
      stopCameraRef.current = null;
      trackRef.current = null;
    };
  }, [cameraActive]);

  const feedbackBorder =
    feedback?.type === 'success'
      ? 'border-emerald-500 ring-2 ring-emerald-200 bg-emerald-50'
      : feedback?.type === 'error'
      ? 'border-rose-500 ring-2 ring-rose-200 bg-rose-50'
      : 'border-stone-300 bg-white';

  return (
    <div className="space-y-2">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="barcode" className="w-5 h-5" />
          </span>
          <input
            ref={inputRef}
            type="text"
            value={code}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)}
            placeholder={placeholder}
            autoFocus
            className={`w-full min-h-[48px] pl-10 pr-3 py-2.5 rounded-xl border text-base font-medium text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-200 transition ${feedbackBorder}`}
          />
        </div>
        <button
          type="submit"
          className="min-h-[48px] px-4 rounded-xl bg-amber-700 hover:bg-amber-800 active:bg-amber-900 text-white font-semibold text-sm flex items-center gap-1.5 cursor-pointer"
        >
          <Icon name="check" className="w-5 h-5" />
          <span>Input</span>
        </button>
        <button
          type="button"
          onClick={() => setCameraActive((v) => !v)}
          className={`min-h-[48px] px-4 rounded-xl border font-semibold text-sm flex items-center gap-1.5 cursor-pointer transition ${
            cameraActive
              ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
              : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
          }`}
        >
          <Icon name="camera" className="w-5 h-5" />
          <span className="hidden sm:inline">{cameraActive ? 'Tutup' : 'Kamera'}</span>
        </button>
      </form>

      {feedback && (
        <div
          className={`px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
              : 'bg-rose-100 text-rose-900 border border-rose-300'
          }`}
        >
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      {cameraError && (
        <div className="px-3 py-2 rounded-lg text-sm bg-rose-50 text-rose-800 border border-rose-200">
          {cameraError}
        </div>
      )}

      {cameraActive && (
        <div className="relative rounded-xl overflow-hidden bg-stone-900 border border-stone-700">
          <video
            ref={videoRef}
            className="w-full max-h-60 object-cover"
            playsInline
            muted
          />

          {/* Tombol Senter & Zoom di pojok kanan atas kamera */}
          {(torchSupported || zoomRange) && (
            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold shadow cursor-pointer transition ${
                    torchOn
                      ? 'bg-amber-400 text-stone-950'
                      : 'bg-stone-950/75 text-white hover:bg-stone-900'
                  }`}
                >
                  {torchOn ? 'Senter: ON' : 'Senter'}
                </button>
              )}
              {zoomRange && (
                <button
                  type="button"
                  onClick={cycleZoom}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-stone-950/75 text-white hover:bg-stone-900 shadow cursor-pointer"
                >
                  {zoomLevel}x
                </button>
              )}
            </div>
          )}

          <div className="absolute inset-x-0 bottom-0 bg-stone-950/75 text-white text-xs px-3 py-1.5 flex items-center justify-between">
            <span>Arahkan kamera ke barcode</span>
            <button
              type="button"
              onClick={() => setCameraActive(false)}
              className="underline font-semibold cursor-pointer"
            >
              Matikan
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
