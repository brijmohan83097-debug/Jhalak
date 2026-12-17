import React from 'react';
import { Check, Loader2, UploadCloud, ShieldCheck, Film, Sparkles, Clock } from 'lucide-react';
import { StepUploadProgress, UploadStepKey } from '../utils/mediaUploadHelper';

interface StepUploadProgressOverlayProps {
  progress: StepUploadProgress;
  isVideo: boolean;
  onCancel?: () => void;
}

const STEPS: { key: UploadStepKey; label: string }[] = [
  { key: 'validating', label: 'Validating video & 60s limit' },
  { key: 'processing', label: 'Processing stream & thumbnail' },
  { key: 'uploading', label: 'Uploading media to cloud' },
  { key: 'publishing', label: 'Publishing reel to feed' },
];

const STEP_ORDER: Record<UploadStepKey, number> = {
  validating: 0,
  processing: 1,
  uploading: 2,
  publishing: 3,
  complete: 4,
};

const formatSec = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export const StepUploadProgressOverlay: React.FC<StepUploadProgressOverlayProps> = ({
  progress,
  isVideo,
  onCancel,
}) => {
  const activeIdx = STEP_ORDER[progress.step];
  const isComplete = progress.step === 'complete' || progress.percent >= 100;

  return (
    <div
      id="step-upload-progress-overlay"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in"
    >
      <div className="w-full max-w-sm rounded-3xl bg-neutral-900 border border-white/15 p-6 shadow-2xl text-white">
        {/* Top Icon & Percentage Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center border ${
                isComplete
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                  : 'bg-rose-500/20 border-rose-500/40 text-rose-400'
              }`}
            >
              {isComplete ? (
                <Check className="w-6 h-6 stroke-[2.5]" />
              ) : progress.step === 'validating' ? (
                <ShieldCheck className="w-5 h-5 animate-pulse" />
              ) : progress.step === 'processing' ? (
                <Film className="w-5 h-5 animate-pulse" />
              ) : progress.step === 'uploading' ? (
                <UploadCloud className="w-5 h-5 animate-bounce" />
              ) : (
                <Sparkles className="w-5 h-5 animate-pulse" />
              )}
            </div>
            <div>
              <h4 className="text-sm font-bold text-white leading-tight">
                {progress.statusText}
              </h4>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                {progress.subText}
              </p>
            </div>
          </div>

          <span
            id="upload-progress-percentage"
            className={`text-lg font-black font-mono tabular-nums ${
              isComplete ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {progress.percent}%
          </span>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-2.5 rounded-full bg-neutral-800 overflow-hidden mb-2.5 border border-white/5">
          <div
            className={`h-full rounded-full transition-all duration-200 ease-out ${
              isComplete
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                : 'bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-500'
            }`}
            style={{ width: `${progress.percent}%` }}
          />
        </div>

        {/* Elapsed & Estimated Time Row */}
        <div className="flex items-center justify-between text-[11px] text-neutral-400 font-mono mb-5 px-0.5">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3 text-neutral-500" />
            Elapsed: {formatSec(progress.elapsedSec)}
          </span>
          <span>
            {isComplete
              ? 'Completed'
              : progress.remainingSec !== null
              ? `~${progress.remainingSec}s remaining`
              : 'Calculating time...'}
          </span>
        </div>

        {/* Step-by-step Checklist */}
        <div className="space-y-2.5 bg-neutral-950/70 rounded-2xl p-3.5 border border-white/10">
          {STEPS.map((st, idx) => {
            const done = activeIdx > idx || isComplete;
            const active = activeIdx === idx && !isComplete;
            const label =
              !isVideo && st.key === 'validating'
                ? 'Validating photo format'
                : !isVideo && st.key === 'publishing'
                ? 'Publishing post to feed'
                : st.label;

            return (
              <div key={st.key} className="flex items-center gap-2.5 text-xs">
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    done
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      : active
                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                      : 'bg-neutral-800 text-neutral-500 border border-white/10'
                  }`}
                >
                  {done ? (
                    <Check className="w-3 h-3 stroke-[3]" />
                  ) : active ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <span className="text-[10px] font-bold">{idx + 1}</span>
                  )}
                </div>
                <span
                  className={
                    done
                      ? 'text-emerald-300 font-semibold'
                      : active
                      ? 'text-white font-semibold'
                      : 'text-neutral-500'
                  }
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Cancel button while uploading */}
        {!isComplete && onCancel && (
          <button
            type="button"
            id="cancel-step-upload-btn"
            onClick={onCancel}
            className="w-full mt-4 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold transition cursor-pointer"
          >
            Cancel Upload
          </button>
        )}
      </div>
    </div>
  );
};
