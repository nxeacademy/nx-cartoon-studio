import React from 'react';
// Custom-generated icon set (52 generations, 51 final PNGs) — every icon was
// generated individually for NX Cartoon Studio: neon purple→blue glow on a
// solid very-dark navy tile matching the panel color. See src/assets/icons/.
import logoPlay from '../assets/icons/logo-play.png';
import navHome from '../assets/icons/nav-home.png';
import navAiDirector from '../assets/icons/nav-ai-director.png';
import navCharacter from '../assets/icons/nav-character.png';
import navAnimation from '../assets/icons/nav-animation.png';
import navScene from '../assets/icons/nav-scene.png';
import navVideoEditor from '../assets/icons/nav-video-editor.png';
import navAudio from '../assets/icons/nav-audio.png';
import navAssets from '../assets/icons/nav-assets.png';
import navTemplates from '../assets/icons/nav-templates.png';
import navExport from '../assets/icons/nav-export.png';
import railMedia from '../assets/icons/rail-media.png';
import railBackgrounds from '../assets/icons/rail-backgrounds.png';
import railEffects from '../assets/icons/rail-effects.png';
import railTransitions from '../assets/icons/rail-transitions.png';
import railStickers from '../assets/icons/rail-stickers.png';
import mediaImport from '../assets/icons/media-import.png';
import mediaSearch from '../assets/icons/media-search.png';
import typeVideo from '../assets/icons/type-video.png';
import typeImage from '../assets/icons/type-image.png';
import typeAudio from '../assets/icons/type-audio.png';
import typeModel from '../assets/icons/type-model.png';
import aiSparkle from '../assets/icons/ai-sparkle.png';
import statusCheck from '../assets/icons/status-check.png';
import statusInfo from '../assets/icons/status-info.png';
import ctrlPlay from '../assets/icons/ctrl-play.png';
import ctrlPause from '../assets/icons/ctrl-pause.png';
import ctrlSkipBack from '../assets/icons/ctrl-skip-back.png';
import ctrlSkipForward from '../assets/icons/ctrl-skip-forward.png';
import ctrlVolume from '../assets/icons/ctrl-volume.png';
import ctrlFullscreen from '../assets/icons/ctrl-fullscreen.png';
import ctrlCamera from '../assets/icons/ctrl-camera.png';
import toolUndo from '../assets/icons/tool-undo.png';
import toolRedo from '../assets/icons/tool-redo.png';
import toolSplit from '../assets/icons/tool-split.png';
import toolCopy from '../assets/icons/tool-copy.png';
import toolPaste from '../assets/icons/tool-paste.png';
import toolDelete from '../assets/icons/tool-delete.png';
import toolDuplicate from '../assets/icons/tool-duplicate.png';
import toolZoom from '../assets/icons/tool-zoom.png';
import toolLock from '../assets/icons/tool-lock.png';
import toolEye from '../assets/icons/tool-eye.png';
import toolSnap from '../assets/icons/tool-snap.png';
import toolText from '../assets/icons/tool-text.png';
import toolMusic from '../assets/icons/tool-music.png';
import toolSettings from '../assets/icons/tool-settings.png';
import toolKey from '../assets/icons/tool-key.png';
import toolSave from '../assets/icons/tool-save.png';
import toolClose from '../assets/icons/tool-close.png';
import nvidiaMark from '../assets/icons/nvidia-mark.png';
import exportRocket from '../assets/icons/export-rocket.png';

export interface IconProps { size?: number; className?: string; style?: React.CSSProperties; title?: string }

function make(src: string) {
  const C = ({ size = 24, className, style, title }: IconProps) => (
    <img src={src} alt={title || ''} title={title} width={size} height={size} draggable={false}
      className={`rounded-[22%] object-cover shrink-0 ${className || ''}`} style={style} />
  );
  return C;
}

export const LogoPlay = make(logoPlay);
export const NavAnimationIcon = make(navAnimation);
export const NavExportIcon = make(navExport);
export const BackgroundsIcon = make(railBackgrounds);
export const EffectsIcon = make(railEffects);
export const TransitionsIcon = make(railTransitions);
export const StickersIcon = make(railStickers);
export const CameraIcon = make(ctrlCamera);
export const SnapIcon = make(toolSnap);
export const ZoomIcon = make(toolZoom);
export const MusicNoteIcon = make(toolMusic);
export const NvidiaMark = make(nvidiaMark);
export const StatusCheckIcon = make(statusCheck);
export const InfoIcon = make(statusInfo);

// Drop-in replacements for the names the UI was built with:
export const Play = make(ctrlPlay);
export const Pause = make(ctrlPause);
export const SkipBack = make(ctrlSkipBack);
export const SkipForward = make(ctrlSkipForward);
export const Scissors = make(toolSplit);
export const Copy = make(toolCopy);
export const ClipboardPaste = make(toolPaste);
export const Trash2 = make(toolDelete);
export const Undo2 = make(toolUndo);
export const Redo2 = make(toolRedo);
export const Lock = make(toolLock);
export const LockOpen = make(toolLock);
export const Eye = make(toolEye);
export const EyeOff = make(toolEye);
export const Plus = make(toolDuplicate);
export const Search = make(mediaSearch);
export const Upload = make(mediaImport);
export const Home = make(navHome);
export const Bot = make(navAiDirector);
export const User = make(navCharacter);
export const Clapperboard = make(navVideoEditor);
export const ImageIcon = make(navScene);
export const Music = make(navAudio);
export const FolderOpen = make(navAssets);
export const LayoutTemplate = make(navTemplates);
export const Rocket = make(exportRocket);
export const Settings = make(toolSettings);
export const Cpu = make(nvidiaMark);
export const Film = make(railMedia);
export const Type = make(toolText);
export const Sparkles = make(aiSparkle);
export const Volume2 = make(ctrlVolume);
export const Maximize = make(ctrlFullscreen);
export const FileVideo = make(typeVideo);
export const FileAudio = make(typeAudio);
export const FileImage = make(typeImage);
export const Box = make(typeModel);
export const Save = make(toolSave);
export const FolderPlus = make(mediaImport);
export const X = make(toolClose);
export const Check = make(statusCheck);
export const AlertTriangle = make(statusInfo);
export const KeyRound = make(toolKey);
export const Gauge = make(statusInfo);
