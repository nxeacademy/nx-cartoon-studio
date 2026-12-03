import { useEffect, useRef } from 'react';
import { Application, Assets, BlurFilter, ColorMatrixFilter, Graphics, Sprite, type Texture } from 'pixi.js';
import { useStore, PREVIEW_QUALITY_FACTORS } from './store';
import { characterLeftPct, clipsAtTime, sampleTransformProps } from '@shared/timeline';
import { pathToFileUrl } from '@shared/fileUrl';
import { clipEffectsOf } from '@shared/effects';
import { chromaUrlState, requestChromaUrl } from './chromaPreview';
import { bodyPoseTransform, sampleClipPose } from '../features/animation';
import type { Asset, Clip } from '@shared/types';

export type PixiStageState = 'loading' | 'ready' | 'fallback';

/** Live host ResizeObservers (Phase 9), keyed by host element so the
 * effect cleanup can disconnect the right one. */
const resizeObservers = new Map<HTMLDivElement, ResizeObserver>();

/**
 * PixiJS 2D stage for the editor preview's CHARACTER layers (Phase 5).
 *
 * The DOM preview used to draw each character as an <img> with only its
 * clip transform applied — the rig pose stored on the clip never moved
 * the picture. This stage renders the same character layers on a real
 * WebGL canvas: every ticker frame it reads the store (playhead,
 * project), samples each active character clip's transform keyframes
 * AND its rig pose (sampleClipPose), and composites the sprite with
 * the body-level pose applied (bodyPoseTransform — root offset/scale
 * in full, torso/head lean damped, since flat art cannot bend limbs).
 * Video/image/text layers stay in the DOM, exactly as before.
 *
 * Failure policy: if WebGL init or ANY texture load fails, the stage
 * reports 'fallback' and the caller keeps the DOM <img> rendering —
 * the editor never loses its characters. (In the packaged Electron
 * app the renderer is file://; if a texture ever fails to upload
 * there, the same fallback covers it.)
 */
export default function PixiCharacterStage({ onStateChange }: { onStateChange: (s: PixiStageState) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(onStateChange);
  stateRef.current = onStateChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let app: Application | null = null;
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      resizeObservers.get(host)?.disconnect();
      resizeObservers.delete(host);
      try { app?.destroy(true, { children: true }); } catch { /* already gone */ }
      app = null;
      host.dataset.pixiStage = 'fallback';
      stateRef.current('fallback');
    };

    (async () => {
      try {
        const a = new Application();
        await a.init({
          backgroundAlpha: 0, antialias: true, resizeTo: host,
          resolution: window.devicePixelRatio || 1, autoDensity: true,
        });
        if (cancelled) { try { a.destroy(true); } catch { /* noop */ } return; }
        app = a;
        host.appendChild(a.canvas);
        a.canvas.style.pointerEvents = 'none';

        // Phase 9: Pixi's resizeTo does not reliably track host resizes
        // driven by the preview proxy-quality scaler (the canvas kept
        // its boot resolution when the quality changed live, so Half /
        // Quarter only took effect after a reload). Observe the host
        // ourselves and resize explicitly — this is what makes the
        // proxy modes real.
        const ro = new ResizeObserver(() => {
          try { a.resize(); } catch { /* app tearing down */ }
        });
        ro.observe(host);
        resizeObservers.set(host, ro);

        const sprites = new Map<string, Sprite>();
        const loading = new Set<string>();
        // Phase 8: per-sprite effect filters + mask shapes, created lazily.
        const filterSets = new Map<string, { b: ColorMatrixFilter; c: ColorMatrixFilter; s: ColorMatrixFilter; blur: BlurFilter }>();
        const masks = new Map<string, Graphics>();
        const ring = new Graphics();
        a.stage.addChild(ring);

        // Sprite key includes the chroma state: toggling keying (or
        // changing its colour/tolerance) loads a fresh texture — the
        // canvas-processed transparent PNG from chromaPreview — instead
        // of retexturing a live sprite.
        const spriteKey = (clip: Clip): string => {
          const fx = clipEffectsOf(clip);
          return fx.chromaKey?.enabled ? `${clip.id}|ck:${fx.chromaKey.color}:${Math.round(fx.chromaKey.tolerance)}` : clip.id;
        };

        const ensureSprite = (clip: Clip, asset: Asset) => {
          const key = spriteKey(clip);
          if (sprites.has(key) || loading.has(key)) return;
          loading.add(key);
          const fx = clipEffectsOf(clip);
          const plainUrl = pathToFileUrl(asset.thumbnail || asset.sourcePath);
          let url = plainUrl;
          if (fx.chromaKey?.enabled) {
            const state = chromaUrlState(plainUrl, fx.chromaKey.color, fx.chromaKey.tolerance);
            if (state === 'pending') { loading.delete(key); return; } // ticker retries when ready
            if (state === 'ready') url = requestChromaUrl(plainUrl, fx.chromaKey.color, fx.chromaKey.tolerance)!;
            // 'failed' → keep the plain texture; the DOM fallback and the
            // export graph still key correctly.
          }
          Assets.load<Texture>(url).then((tex) => {
            loading.delete(key);
            if (cancelled || !app) return;
            if (!tex || tex.width === 0) { fail(); return; }
            const sp = new Sprite(tex);
            sp.anchor.set(0.5, 0.5);
            sp.visible = false;
            sprites.set(key, sp);
            a.stage.addChild(sp);
            a.stage.removeChild(ring); a.stage.addChild(ring); // ring stays on top
          }).catch(() => { loading.delete(key); fail(); });
        };

        a.ticker.add(() => {
          if (!app || cancelled) return;
          const s = useStore.getState();
          const W = a.screen.width, H = a.screen.height;
          const active = clipsAtTime(s.project, s.playhead);
          const hasVideo = active.some((c) => c.type === 'video');
          const chars = hasVideo ? [] : active.filter((c) => c.type === 'character');
          const liveKeys = new Set(chars.map((c) => spriteKey(c)));
          for (const [key, sp] of sprites) if (!liveKeys.has(key)) sp.visible = false;
          ring.clear();
          for (const clip of chars) {
            const asset = s.project.assets.find((x) => x.id === clip.assetId);
            if (!asset) continue;
            ensureSprite(clip, asset);
            const key = spriteKey(clip);
            const sp = sprites.get(key);
            if (!sp || !sp.texture || sp.texture.width === 0) continue;
            const vp = sampleTransformProps(clip, s.playhead);
            const bt = bodyPoseTransform(sampleClipPose(clip, s.playhead));
            // Phase 9: vp.x/vp.y are FULL-stage px — inside the proxy
            // scaler the stage is factor× smaller, so scale the px
            // offsets by the factor (positions stay identical at
            // every preview quality).
            const qf = PREVIEW_QUALITY_FACTORS[s.previewQuality];
            const dispH = H * 0.46 * vp.scale * bt.scale;
            const dispW = dispH * (sp.texture.width / sp.texture.height);
            const k = dispH / 175; // rig design units → px (175 ≈ full-body span)
            const leftPct = characterLeftPct(clip) / 100;
            sp.width = dispW;
            sp.height = dispH;
            if (vp.flipX) sp.scale.x = -Math.abs(sp.scale.x);
            sp.x = W * leftPct + dispW / 2 + vp.x * qf + bt.dx * k;
            sp.y = H * 0.96 - dispH / 2 + vp.y * qf + bt.dy * k;
            sp.rotation = ((vp.rotation + bt.rotation) * Math.PI) / 180;
            sp.alpha = vp.opacity;
            sp.visible = true;
            // Phase 8 clip effects on the Pixi layer: eq via three
            // ColorMatrixFilters (brightness / contrast / saturate are
            // independent matrices), blur via BlurFilter, shape mask via
            // a Graphics mask redrawn to the sprite's box each frame.
            const fx = clipEffectsOf(clip);
            const needsFilters = fx.brightness !== 0 || fx.contrast !== 1 || fx.saturation !== 1 || fx.blur > 0;
            if (needsFilters) {
              let set = filterSets.get(key);
              if (!set) {
                set = { b: new ColorMatrixFilter(), c: new ColorMatrixFilter(), s: new ColorMatrixFilter(), blur: new BlurFilter({ strength: 0 }) };
                filterSets.set(key, set);
              }
              set.b.brightness(1 + fx.brightness, false);
              set.c.contrast(fx.contrast, false);
              set.s.saturate(fx.saturation, false);
              set.blur.strength = fx.blur / 2;
              sp.filters = [set.b, set.c, set.s, set.blur];
            } else if (sp.filters) {
              sp.filters = null;
            }
            if (fx.mask) {
              let g = masks.get(key);
              if (!g) { g = new Graphics(); masks.set(key, g); a.stage.addChild(g); }
              const mx = sp.x - dispW / 2 + (fx.mask.x / 100) * dispW;
              const my = sp.y - dispH / 2 + (fx.mask.y / 100) * dispH;
              const mw = (fx.mask.width / 100) * dispW;
              const mh = (fx.mask.height / 100) * dispH;
              g.clear();
              if (fx.mask.shape === 'ellipse') g.ellipse(mx + mw / 2, my + mh / 2, mw / 2, mh / 2).fill({ color: 0xffffff });
              else g.rect(mx, my, mw, mh).fill({ color: 0xffffff });
              g.visible = true;
              sp.mask = g;
            } else if (sp.mask) {
              const g = masks.get(key);
              if (g) g.visible = false;
              sp.mask = null;
            }
            if (s.selectedClipId === clip.id) {
              ring.rect(sp.x - dispW / 2, sp.y - dispH / 2, dispW, dispH)
                .stroke({ color: 0xc4b5fd, width: 2, alpha: 0.95 });
            }
          }
        });

        host.dataset.pixiStage = 'ready';
        stateRef.current('ready');
      } catch {
        fail();
      }
    })();

    return () => {
      cancelled = true;
      resizeObservers.get(host)?.disconnect();
      resizeObservers.delete(host);
      try { app?.destroy(true, { children: true }); } catch { /* noop */ }
      app = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // zIndex 2: the canvas must paint ABOVE the background image/video
  // layers (z 0) and below onion ghosts (3), drag hit-areas (4) and
  // text overlays (5) in the preview stage.
  return <div ref={hostRef} data-pixi-stage="loading" className="absolute inset-0" style={{ pointerEvents: 'none', zIndex: 2 }} aria-hidden />;
}
