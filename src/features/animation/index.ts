/**
 * NX Cartoon Studio — 2D Animation System.
 * Real editable keyframe engine + preset library + facial system + lip-sync.
 * See INTEGRATION.md for wiring into the Animation Studio view and timeline.
 */
export * from './types';
export * from './easing';
export * from './engine';
export * from './blink';
export * from './presets';
export * from './lipsync/visemes';
export * from './lipsync/dictionary';
export * from './lipsync/mapping';
export * from './rig';
export * from './lipsync/generate';
export * from './facial';
export { AnimationPresetLibrary } from './components/AnimationPresetLibrary';
export { StickFigurePreview } from './components/StickFigurePreview';
export { LipSyncPanel, BlinkPanel } from './components/LipSyncPanel';
export { RigEditor } from './components/RigEditor';
export { FrameStrip } from './components/FrameStrip';
export { FaceOverlays } from './components/FaceOverlays';
