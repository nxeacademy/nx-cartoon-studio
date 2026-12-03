import { useRef, useState } from 'react';
import type { EasingName } from '../types';

export interface FrameStripProps {
  clipName: string;
  clipStart: number;
  clipDuration: number;
  fps: number;
  /** Absolute times of this clip's keyframe stamps (unique, sorted). */
  keyframeTimes: number[];
  playhead: number;
  onionSkin: boolean;
  disabled?: boolean;
  onToggleOnion: (v: boolean) => void;
  onSeek: (absoluteTime: number) => void;
  /** Write the clip's current sampled pose as a keyframe at the playhead. */
  onAddPoseKeyframe: () => void;
  /** Delete every keyframe stamped at the playhead. */
  onDeleteKeyframesAtPlayhead: () => void;
  /** Set the segment easing of the keyframes stamped at the playhead. */
  onSetEasing: (easing: EasingName) => void;
}

export const EASING_NAMES: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bounce', 'overshoot'];

/**
 * Frame-by-frame strip for one character clip: frame ticks at the
 * project fps, a diamond per keyframe stamp, click/drag to scrub the
 * playhead frame-accurately, onion-skin toggle, and the keyframe
 * add/delete/easing controls for the playhead stamp.
 */
export function FrameStrip({
  clipName, clipStart, clipDuration, fps, keyframeTimes, playhead,
  onionSkin, disabled = false, onToggleOnion, onSeek, onAddPoseKeyframe,
  onDeleteKeyframesAtPlayhead, onSetEasing,
}: FrameStripProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [easing, setEasing] = useState<EasingName>('easeInOut');
  const totalFrames = Math.max(1, Math.round(clipDuration * fps));
  const tickStep = Math.max(1, Math.ceil(totalFrames / 90));
  const local = Math.min(Math.max(playhead - clipStart, 0), clipDuration);
  const frame = Math.min(totalFrames, Math.floor(local * fps));
  const atKeyframe = keyframeTimes.some((t) => Math.abs(t - playhead) <= 0.02);

  const seekFromClientX = (clientX: number) => {
    const rect = stripRef.current!.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    // Frame-accurate: snap the seek to whole frames inside the clip.
    const f = Math.round(frac * totalFrames);
    onSeek(clipStart + f / fps);
  };
  const onStripDown = (e: React.PointerEvent) => {
    if (disabled) return;
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const btn = "px-2 py-1 rounded-md bg-[#232A5E] hover:bg-[#2C3570] text-[11px] disabled:opacity-40";
  return (
    <div data-testid="frame-strip">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-semibold text-[12px]">Frames — {clipName}</span>
        <span className="text-[11px] text-[#9CA0CC] tabular-nums">frame {frame}/{totalFrames} · {local.toFixed(2)}s of {clipDuration.toFixed(2)}s</span>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-[11px] text-[#9CA0CC] cursor-pointer" title="Ghost the poses at the neighbouring keyframe stamps over the preview and the rig editor">
          <input type="checkbox" checked={onionSkin} onChange={(e) => onToggleOnion(e.target.checked)} className="accent-[#38BDF8] w-[13px] h-[13px]" />
          Onion skin
        </label>
      </div>
      <div ref={stripRef} onPointerDown={onStripDown} data-testid="frame-strip-track"
        className="relative h-[36px] mt-1.5 rounded-lg border border-[#2B2F5C] overflow-hidden cursor-crosshair"
        style={{ background: 'linear-gradient(180deg,#141A45,#0D1030)' }}>
        {Array.from({ length: Math.floor(totalFrames / tickStep) + 1 }, (_, i) => i * tickStep).map((f) => (
          <div key={f} className="absolute top-0 bottom-0 w-px bg-white/8" style={{ left: `${(f / totalFrames) * 100}%` }}>
            {f % (fps) === 0 && <span className="absolute top-[1px] left-[2px] text-[8.5px] text-[#7C81B3]">{(f / fps).toFixed(0)}s</span>}
          </div>
        ))}
        <div className="absolute top-0 bottom-0 bg-[#7C3AED]/25" style={{ left: 0, width: `${(local / clipDuration) * 100}%` }} />
        {keyframeTimes.map((t) => (
          <div key={t} data-kf-stamp={t.toFixed(2)} title={`Keyframe stamp at ${t.toFixed(2)}s`}
            className="absolute bottom-[5px] w-[8px] h-[8px] rotate-45 bg-[#F5C542] shadow-[0_0_6px_rgba(245,197,66,.8)]"
            style={{ left: `calc(${((t - clipStart) / clipDuration) * 100}% - 4px)` }} />
        ))}
        <div className="absolute top-0 bottom-0 w-[2px] bg-[#38BDF8] shadow-[0_0_7px_rgba(56,189,248,.9)]" style={{ left: `${(local / clipDuration) * 100}%` }} />
      </div>
      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
        <button className={btn} disabled={disabled} onClick={onAddPoseKeyframe} title="Store the pose sampled at the playhead as an editable pose keyframe">+ Pose keyframe @ playhead</button>
        <button className={btn} disabled={disabled || !atKeyframe} onClick={onDeleteKeyframesAtPlayhead} title={atKeyframe ? 'Delete the keyframe stamp at the playhead' : 'No keyframe stamp at the playhead'}>Delete stamp</button>
        <span className="w-px h-4 bg-[#2B2F5C] mx-0.5" />
        <label className="text-[11px] text-[#9CA0CC]">Segment easing
          <select value={easing} onChange={(e) => setEasing(e.target.value as EasingName)} disabled={disabled}
            className="ml-1.5 bg-[#171A3D] border border-[#2B2F5C] rounded-md px-1.5 py-1 text-[11px] text-white">
            {EASING_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button className={btn} disabled={disabled || !atKeyframe} onClick={() => onSetEasing(easing)} title="Apply this easing to the segment starting at the playhead stamp">Apply @ playhead</button>
        <span className="text-[10.5px] text-[#7C81B3]">{keyframeTimes.length} stamp(s) on this clip{atKeyframe ? ' · playhead is on a stamp' : ''}</span>
      </div>
    </div>
  );
}
