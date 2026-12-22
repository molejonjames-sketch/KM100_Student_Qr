import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Flashlight,
  ImageUp,
  Keyboard,
  Nfc,
  RefreshCw,
  SwitchCamera,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import type { ScanMethod } from '../types';

export interface ScanFeedback {
  type: 'present' | 'late' | 'duplicate' | 'error';
  title: string;
  subtitle: string;
  timestamp: string;
}

interface QrScannerPanelProps {
  disabled?: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onScanValue: (rawValue: string, method: ScanMethod) => Promise<void>;
  lastFeedback: ScanFeedback | null;
}

interface VideoDevice {
  deviceId: string;
  label: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

const SCAN_INTERVAL_MS = 90;
const MAX_DECODE_DIMENSION = 640;
const DUPLICATE_COOLDOWN_MS = 2200;

function isLikelyFrontCamera(label: string, facing: 'environment' | 'user'): boolean {
  if (facing === 'user') return true;
  return /\b(front|user|facetime|selfie|integrated)\b/i.test(label);
}

function formatCameraError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Camera permission was denied. Allow camera access in your browser site settings, then click Retry.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'No camera was detected on this device. Connect a webcam or use Image Upload / Manual Code below.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Camera is currently in use by another app. Close other video apps and click Retry.';
    }
  }
  return err instanceof Error
    ? err.message
    : 'Unable to access camera. Check permissions or use image upload / manual code.';
}

export function QrScannerPanel({
  disabled = false,
  soundEnabled,
  onToggleSound,
  onScanValue,
  lastFeedback,
}: QrScannerPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const lastDecodedRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const busyScanRef = useRef(false);
  const scanTickRef = useRef(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devices, setDevices] = useState<VideoDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [reticleFlash, setReticleFlash] = useState<'present' | 'late' | 'duplicate' | 'error' | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);
  const nfcInputRef = useRef<HTMLInputElement | null>(null);
  const [nfcValue, setNfcValue] = useState('');
  const [nfcFocused, setNfcFocused] = useState(false);
  const [submittingNfc, setSubmittingNfc] = useState(false);
  const [scanMode, setScanMode] = useState<'qr' | 'nfc'>(() => {
    try {
      return localStorage.getItem('km100_scanner_mode') === 'nfc' ? 'nfc' : 'qr';
    } catch {
      return 'qr';
    }
  });

  const activeDeviceLabel =
    devices.find((d) => d.deviceId === selectedDeviceId)?.label ?? '';
  const mirrorPreview = isLikelyFrontCamera(activeDeviceLabel, facingMode);

  // Initialize native BarcodeDetector when available in Chromium browsers
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
      try {
        detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        detectorRef.current = null;
      }
    }
  }, []);

  // Flash the scan reticle briefly when feedback updates
  useEffect(() => {
    if (!lastFeedback) return;
    setReticleFlash(lastFeedback.type);
    const id = window.setTimeout(() => setReticleFlash(null), 900);
    return () => window.clearTimeout(id);
  }, [lastFeedback]);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
    setZoomRange(null);
    setZoomValue(1);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setDevices(cams);
    } catch {
      // Ignore enumerate failure
    }
  }, []);

  const handleDecodedPayload = useCallback(
    async (raw: string, method: ScanMethod) => {
      const now = Date.now();
      if (
        lastDecodedRef.current.value === raw &&
        now - lastDecodedRef.current.at < DUPLICATE_COOLDOWN_MS
      ) {
        return;
      }
      if (busyScanRef.current) return;
      busyScanRef.current = true;
      lastDecodedRef.current = { value: raw, at: now };
      try {
        await onScanValue(raw, method);
      } finally {
        busyScanRef.current = false;
      }
    },
    [onScanValue]
  );

  const startCamera = useCallback(
    async (overrideDeviceId?: string, overrideFacing?: 'environment' | 'user') => {
      if (disabled) return;
      stopCamera();
      setCameraError(null);
      setStartingCamera(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setStartingCamera(false);
        setCameraError(
          'Live camera API is unavailable in this browser context. Use Upload QR Image or Manual Student Code below.'
        );
        return;
      }

      const targetFacing = overrideFacing ?? facingMode;
      const targetDevice = overrideDeviceId ?? selectedDeviceId;

      const constraints: MediaStreamConstraints = {
        audio: false,
        video: targetDevice
          ? { deviceId: { exact: targetDevice }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      };

      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          await video.play();
        }

        const [track] = stream.getVideoTracks();
        if (track) {
          const settings = track.getSettings();
          if (settings.deviceId) {
            setSelectedDeviceId(settings.deviceId);
          }
          if (settings.facingMode === 'user' || settings.facingMode === 'environment') {
            setFacingMode(settings.facingMode);
          }

          const caps =
            typeof track.getCapabilities === 'function'
              ? (track.getCapabilities() as MediaTrackCapabilities & {
                  torch?: boolean;
                  zoom?: { min: number; max: number; step?: number };
                  focusMode?: string[];
                })
              : null;

          setTorchSupported(Boolean(caps?.torch));

          if (caps?.zoom && caps.zoom.max > caps.zoom.min) {
            const min = caps.zoom.min;
            const max = Math.min(caps.zoom.max, 4);
            const step = caps.zoom.step && caps.zoom.step > 0 ? caps.zoom.step : 0.1;
            setZoomRange({ min, max, step });
            setZoomValue(min);
          }

          if (caps?.focusMode?.includes('continuous')) {
            track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              })
              .catch(() => undefined);
          }
        }

        await refreshDevices();
        setCameraActive(true);
      } catch (err) {
        stopCamera();
        setCameraError(formatCameraError(err));
      } finally {
        setStartingCamera(false);
      }
    },
    [disabled, facingMode, selectedDeviceId, refreshDevices, stopCamera]
  );

  // Throttled QR scanning loop (native BarcodeDetector first, scaled jsQR fallback)
  useEffect(() => {
    if (!cameraActive || disabled) return;

    let cancelled = false;

    const scheduleNext = () => {
      if (!cancelled) {
        timerRef.current = window.setTimeout(() => void scanFrame(), SCAN_INTERVAL_MS);
      }
    };

    const scanFrame = async () => {
      if (cancelled) return;
      if (document.visibilityState === 'hidden' || busyScanRef.current) {
        scheduleNext();
        return;
      }

      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (video && video.readyState >= video.HAVE_ENOUGH_DATA) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        if (vw > 0 && vh > 0) {
          // Prefer hardware-accelerated BarcodeDetector when available
          if (detectorRef.current) {
            try {
              const results = await detectorRef.current.detect(video);
              const hit = results.find((r) => Boolean(r.rawValue));
              if (hit?.rawValue) {
                await handleDecodedPayload(hit.rawValue, 'qr');
                scheduleNext();
                return;
              }
            } catch {
              detectorRef.current = null;
            }
          }

          // Scaled jsQR fallback for fast CPU decoding
          if (canvas) {
            const scale = Math.min(1, MAX_DECODE_DIMENSION / Math.max(vw, vh));
            const dw = Math.max(1, Math.round(vw * scale));
            const dh = Math.max(1, Math.round(vh * scale));
            if (canvas.width !== dw) canvas.width = dw;
            if (canvas.height !== dh) canvas.height = dh;

            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, dw, dh);
              const imageData = ctx.getImageData(0, 0, dw, dh);
              scanTickRef.current += 1;
              const code = jsQR(imageData.data, dw, dh, {
                inversionAttempts: scanTickRef.current % 3 === 0 ? 'attemptBoth' : 'dontInvert',
              });
              if (code?.data) {
                await handleDecodedPayload(code.data, 'qr');
              }
            }
          }
        }
      }

      scheduleNext();
    };

    timerRef.current = window.setTimeout(() => void scanFrame(), SCAN_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [cameraActive, disabled, handleDecodedPayload]);

  // Stop camera on unmount or when session becomes disabled/finalized or in NFC mode
  useEffect(() => {
    if (disabled || scanMode === 'nfc') stopCamera();
    return () => stopCamera();
  }, [disabled, scanMode, stopCamera]);

  useEffect(() => {
    try {
      localStorage.setItem('km100_scanner_mode', scanMode);
    } catch {
      // Ignore storage errors
    }
    if (scanMode === 'nfc' && !disabled) {
      const id = window.setTimeout(() => nfcInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [scanMode, disabled]);

  const handleSwitchFacing = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    setSelectedDeviceId('');
    if (cameraActive) {
      void startCamera('', nextFacing);
    }
  };

  const handleSelectDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    const dev = devices.find((d) => d.deviceId === deviceId);
    const nextFacing = dev && isLikelyFrontCamera(dev.label, 'environment') ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraActive) {
      void startCamera(deviceId, nextFacing);
    }
  };

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleZoomChange = async (nextZoom: number) => {
    setZoomValue(nextZoom);
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore unsupported runtime zoom constraint
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const code = jsQR(imageData.data, w, h, {
          inversionAttempts: 'attemptBoth',
        });
        if (code?.data) {
          void handleDecodedPayload(code.data, 'qr');
        } else {
          void onScanValue('__UNREADABLE_QR_IMAGE__', 'qr');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim() || disabled) return;
    setSubmittingManual(true);
    try {
      await onScanValue(manualCode.trim(), 'manual_code');
      setManualCode('');
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleNfcSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nfcValue.trim();
    if (!trimmed || disabled || submittingNfc) return;
    const now = Date.now();
    if (
      lastDecodedRef.current.value === trimmed &&
      now - lastDecodedRef.current.at < DUPLICATE_COOLDOWN_MS
    ) {
      setNfcValue('');
      nfcInputRef.current?.focus();
      return;
    }
    lastDecodedRef.current = { value: trimmed, at: now };
    setSubmittingNfc(true);
    setNfcValue('');
    try {
      await onScanValue(trimmed, 'nfc');
    } finally {
      setSubmittingNfc(false);
      window.setTimeout(() => nfcInputRef.current?.focus(), 20);
    }
  };

  const reticleBorderClass =
    reticleFlash === 'present'
      ? 'border-emerald-400'
      : reticleFlash === 'late'
      ? 'border-amber-400'
      : reticleFlash === 'duplicate'
      ? 'border-sky-400'
      : reticleFlash === 'error'
      ? 'border-rose-400'
      : 'border-[var(--km-accent)]';

  return (
    <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Check-in scanner mode"
            className="inline-flex rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setScanMode('qr')}
              aria-pressed={scanMode === 'qr'}
              className={`inline-flex min-h-[44px] sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                scanMode === 'qr'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] shadow-xs'
                  : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Camera QR</span>
            </button>
            <button
              type="button"
              onClick={() => setScanMode('nfc')}
              aria-pressed={scanMode === 'nfc'}
              className={`inline-flex min-h-[44px] sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                scanMode === 'nfc'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] shadow-xs'
                  : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
              }`}
            >
              <Nfc className="h-3.5 w-3.5 text-[var(--km-primary)]" />
              <span>NFC Tap</span>
            </button>
          </div>
          {scanMode === 'qr' && cameraActive && (
            <span className="rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              Active
            </span>
          )}
          {scanMode === 'nfc' && !disabled && nfcFocused && (
            <span className="rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              Reader Ready
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute scan sounds' : 'Enable scan sounds'}
            title={soundEnabled ? 'Mute scan sounds' : 'Enable scan sounds'}
            className="inline-flex min-h-[44px] sm:min-h-0 sm:h-8 items-center gap-1 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-2.5 text-xs font-medium text-[var(--km-text)] hover:bg-[var(--km-surface)] cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
            )}
            <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>

          {scanMode === 'qr' && cameraActive && torchSupported && (
            <button
              type="button"
              onClick={() => void handleToggleTorch()}
              className={`inline-flex min-h-[44px] sm:min-h-0 sm:h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold cursor-pointer ${
                torchOn
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] text-[var(--km-text)]'
              }`}
            >
              <Flashlight className="h-3.5 w-3.5" />
              <span>{torchOn ? 'Torch On' : 'Torch'}</span>
            </button>
          )}

          {scanMode === 'qr' && (
            <button
              type="button"
              disabled={disabled || startingCamera}
              onClick={handleSwitchFacing}
              aria-label="Switch Front or Rear Camera"
              title="Switch Front / Rear Camera"
              className="inline-flex min-h-[44px] sm:min-h-0 sm:h-8 items-center gap-1 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-2.5 text-xs font-medium text-[var(--km-text)] hover:bg-[var(--km-surface)] disabled:opacity-50 cursor-pointer"
            >
              <SwitchCamera className="h-3.5 w-3.5" />
              <span>{facingMode === 'environment' ? 'Rear' : 'Front'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Camera selector if multiple cameras */}
      {scanMode === 'qr' && devices.length > 1 && (
        <select
          aria-label="Select camera device"
          value={selectedDeviceId}
          onChange={(e) => handleSelectDevice(e.target.value)}
          className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)]/60 px-2.5 py-1.5 text-base sm:text-xs text-[var(--km-text)]"
        >
          {devices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>
      )}

      {scanMode === 'nfc' ? (
        <form
          onSubmit={handleNfcSubmit}
          onClick={() => nfcInputRef.current?.focus()}
          className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
            disabled
              ? 'border-[var(--km-border)] bg-[var(--km-surface-muted)]/40 opacity-60'
              : nfcFocused
              ? 'border-emerald-500/70 bg-emerald-50/40 dark:bg-emerald-950/20'
              : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)]/40 cursor-pointer'
          }`}
        >
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--km-primary)]/10 text-[var(--km-primary)]">
            <Nfc className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-[var(--km-text)]">
            {disabled
              ? 'Session Finalized'
              : nfcFocused
              ? 'Ready — Tap NFC Card on Reader'
              : 'Click Here to Activate NFC Reader'}
          </p>
          <p className="mt-1 text-xs text-[var(--km-text-muted)]">
            USB NFC readers automatically type the Card UID and submit check-in.
          </p>
          <div className="mt-3 flex items-center gap-2 max-w-sm mx-auto">
            <input
              ref={nfcInputRef}
              type="text"
              aria-label="NFC Card UID input"
              disabled={disabled}
              value={nfcValue}
              onFocus={() => setNfcFocused(true)}
              onBlur={() => setNfcFocused(false)}
              onChange={(e) => setNfcValue(e.target.value)}
              placeholder="Waiting for NFC card tap…"
              className="w-full h-10 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 text-center text-base sm:text-xs font-mono-tabular uppercase text-[var(--km-text)] placeholder:normal-case placeholder:font-sans placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)]"
            />
            <button
              type="submit"
              disabled={disabled || submittingNfc || !nfcValue.trim()}
              className="h-10 shrink-0 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-50 px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              Tap In
            </button>
          </div>
        </form>
      ) : (
        <>
          {/* Video Viewport */}
          <div className="relative aspect-[4/3] sm:aspect-video w-full overflow-hidden rounded-xl border border-[var(--km-border)] bg-[#0a0e17] flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'} ${
            mirrorPreview ? 'video-mirror' : ''
          }`}
        />
        <canvas ref={canvasRef} className="hidden" />

        {cameraActive ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div
              className={`h-44 w-44 sm:h-52 sm:w-52 rounded-xl border-2 transition-colors duration-150 ${reticleBorderClass} shadow-[0_0_0_9999px_rgba(10,14,23,0.42)]`}
            />
            <span className="mt-3 rounded-md bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/90">
              Center student QR badge inside the frame
            </span>
          </div>
        ) : (
          <div className="p-6 text-center text-slate-300 space-y-3">
            <Camera className="mx-auto h-9 w-9 text-slate-400" />
            <p className="text-xs text-slate-300 max-w-xs mx-auto">
              {disabled
                ? 'This class session is finalized. Reopen it to resume live QR scanning.'
                : 'Start the camera to scan student QR badges automatically.'}
            </p>
            {!disabled && (
              <button
                type="button"
                disabled={startingCamera}
                onClick={() => void startCamera()}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>{startingCamera ? 'Starting Camera…' : 'Start Live QR Camera'}</span>
              </button>
            )}
          </div>
        )}

        {cameraActive && (
          <button
            type="button"
            onClick={stopCamera}
            className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white border border-white/15 cursor-pointer"
          >
            <CameraOff className="h-3.5 w-3.5" />
            <span>Stop Camera</span>
          </button>
        )}
      </div>

      {/* Hardware Zoom Slider when supported */}
      {cameraActive && zoomRange && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 px-3 py-1.5">
          <ZoomIn className="h-3.5 w-3.5 text-[var(--km-text-muted)] shrink-0" />
          <input
            type="range"
            aria-label="Camera zoom"
            min={zoomRange.min}
            max={zoomRange.max}
            step={zoomRange.step}
            value={zoomValue}
            onChange={(e) => void handleZoomChange(Number(e.target.value))}
            className="w-full accent-[var(--km-primary)] cursor-pointer"
          />
          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--km-text-muted)] shrink-0">
            {zoomValue.toFixed(1)}x
          </span>
        </div>
      )}

      {cameraError && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <span>{cameraError}</span>
          <button
            type="button"
            onClick={() => void startCamera()}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white/80 dark:bg-amber-900/40 px-2 py-1 text-[11px] font-semibold hover:bg-white cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}
        </>
      )}

      {/* Visual Scan Feedback */}
      {lastFeedback && (
        <div
          role="status"
          className={`rounded-lg border px-3.5 py-2.5 text-xs ${
            lastFeedback.type === 'present'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : lastFeedback.type === 'late'
              ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              : lastFeedback.type === 'duplicate'
              ? 'border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
              : 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">{lastFeedback.title}</span>
            <span className="font-mono-tabular text-[10px] opacity-80">{lastFeedback.timestamp}</span>
          </div>
          <p className="mt-0.5 text-[11px] opacity-90">{lastFeedback.subtitle}</p>
        </div>
      )}

      {/* Fallbacks: Manual Code & Image Upload */}
      <div className="space-y-2.5 pt-2.5 border-t border-[var(--km-border)]">
        <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Keyboard className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--km-text-muted)]" />
            <input
              type="text"
              aria-label="Manual student code or QR token"
              disabled={disabled}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="KM100-STU-001 or QR token"
              className="w-full h-11 sm:h-10 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-9 pr-3 text-base sm:text-xs font-mono-tabular text-[var(--km-text)] placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)] disabled:opacity-50"
            />
          </div>
          <button
            type="submit"
            disabled={disabled || submittingManual || !manualCode.trim()}
            className="h-10 shrink-0 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-50 px-4 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            Check In
          </button>
        </form>

        <label
          className={`flex w-full h-10 items-center justify-center gap-2 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-3 text-xs font-semibold text-[var(--km-text)] hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors ${
            disabled ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
          }`}
        >
          <ImageUp className="h-4 w-4 text-[var(--km-primary)] shrink-0" />
          <span>Upload QR Image</span>
          <input
            type="file"
            accept="image/*"
            disabled={disabled}
            onChange={handleImageUpload}
            className="sr-only"
          />
        </label>
      </div>
    </div>
  );
}
