import React from 'react';
import { X, Film, Clapperboard, ChevronRight } from 'lucide-react';

interface DualUploadPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectShortReel: () => void;
  onSelectLongVideo: () => void;
}

export const DualUploadPickerModal: React.FC<DualUploadPickerModalProps> = ({
  isOpen,
  onClose,
  onSelectShortReel,
  onSelectLongVideo,
}) => {
  if (!isOpen) return null;

  return (
    <div
      id="dual-upload-picker-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        id="dual-upload-picker-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-neutral-200/80 dark:border-neutral-800">
          <div>
            <h2 className="text-base font-bold text-neutral-900 dark:text-white">
              Create & Upload
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Choose video format to publish on Jhalak Reels
            </p>
          </div>
          <button
            id="dual-upload-picker-close-btn"
            type="button"
            onClick={onClose}
            aria-label="Close upload picker"
            className="p-1.5 rounded-full text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2 Clear Options: Short Reel & Long Video */}
        <div className="p-4 space-y-3 pb-safe pb-5">
          <button
            id="upload-picker-short-reel-btn"
            type="button"
            onClick={onSelectShortReel}
            className="w-full p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-rose-400/70 dark:hover:border-rose-500/60 bg-neutral-50/80 dark:bg-neutral-800/50 hover:bg-rose-50/60 dark:hover:bg-rose-950/20 flex items-center gap-4 text-left transition active:scale-[0.99] group cursor-pointer"
          >
            <div className="w-12 h-14 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 text-white flex flex-col items-center justify-center shrink-0 shadow-md">
              <Clapperboard className="w-5 h-5" />
              <span className="text-[9px] font-extrabold tracking-tight mt-0.5">9:16</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-neutral-900 dark:text-white">
                  Short Reel
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
                  Vertical
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Camera, Effects, Mix & fast vertical clips (up to 60s)
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
          </button>

          <button
            id="upload-picker-long-video-btn"
            type="button"
            onClick={onSelectLongVideo}
            className="w-full p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-sky-400/70 dark:hover:border-sky-500/60 bg-neutral-50/80 dark:bg-neutral-800/50 hover:bg-sky-50/60 dark:hover:bg-sky-950/20 flex items-center gap-4 text-left transition active:scale-[0.99] group cursor-pointer"
          >
            <div className="w-14 h-11 rounded-xl bg-gradient-to-tr from-sky-600 via-indigo-600 to-blue-500 text-white flex flex-col items-center justify-center shrink-0 shadow-md">
              <Film className="w-5 h-5" />
              <span className="text-[9px] font-extrabold tracking-tight">16:9</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-neutral-900 dark:text-white">
                  Long Video
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  Full Length
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Landscape MP4/MOV/WebM with Title, Poster & Category
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
