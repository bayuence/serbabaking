import { useEffect, useRef, useState } from 'preact/hooks';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Icon } from './Icon';

interface ScannerProps {
  onScan: (barcode: string) => void;
  placeholder?: string;
  feedback?: { type: 'success' | 'error'; message: string } | null;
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

export function Scanner({
  onScan,
  placeholder = 'Scan barcode atau ketik kode lalu Enter...',
  feedback,
}: ScannerProps) {
  const [code, setCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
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

  useEffect(() => {
    if (!cameraActive) {
      stopCameraRef.current?.();
      stopCameraRef.current = null;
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

      if (window.BarcodeDetector) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const video = videoRef.current;
          if (!video) return;
          video.srcObject = stream;
          await video.play();

          const allFormats = window.BarcodeDetector.getSupportedFormats
            ? await window.BarcodeDetector.getSupportedFormats()
            : [
                'aztec', 'code_128', 'code_39', 'code_93', 'codabar',
                'data_matrix', 'ean_13', 'ean_8', 'itf', 'pdf417',
                'qr_code', 'upc_a', 'upc_e',
              ];
          const detector = new window.BarcodeDetector({ formats: allFormats });

          let rafId = 0;
          const tick = async () => {
            if (cancelled) return;
            if (video.readyState >= 2) {
              try {
                const results = await detector.detect(video);
                if (results.length > 0 && results[0].rawValue) {
                  emitScan(results[0].rawValue);
                }
              } catch {
                // Abaikan error frame tunggal
              }
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);

          stopCameraRef.current = () => {
            cancelAnimationFrame(rafId);
            stream.getTracks().forEach((t) => t.stop());
          };
          return;
        } catch {
          // Lanjut ke fallback ZXing jika BarcodeDetector gagal
        }
      }

      try {
        const reader = new BrowserMultiFormatReader();
        const video = videoRef.current;
        if (!video) return;
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          video,
          (result) => {
            if (result && !cancelled) {
              emitScan(result.getText());
            }
          }
        );
        stopCameraRef.current = () => {
          controls.stop();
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
            className="w-full max-h-56 object-cover"
            playsInline
            muted
          />
          <div className="absolute inset-x-0 bottom-0 bg-stone-950/75 text-white text-xs px-3 py-1.5 flex items-center justify-between">
            <span>Mode scan beruntun aktif — arahkan kamera ke barcode</span>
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
