import { useEffect, useRef } from 'react';
import { Application, Assets, Graphics, Sprite, type Texture } from 'pixi.js';
import { useStore } from './store';
import { clipsAtTime, sampleTransformProps } from '@shared/timeline';
import { pathToFileUrl } from '@shared/fileUrl';
import { bodyPoseTransform, sampleClipPose } from '../features/animation';
import type { Asset, Clip } from '@shared/types';

export type PixiStageState = 'loading' | 'ready' | 'fallback';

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

        const sprites = new Map<string, Sprite>();
        const loading = new Set<string>();
        const ring = new Graphics();
        a.stage.addChild(ring);

        const ensureSprite = (clip: Clip, asset: Asset) => {
          if (sprites.has(clip.id) || loading.has(clip.id)) return;
          loading.add(clip.id);
          const url = pathToFileUrl(asset.thumbnail || asset.sourcePath);
          Assets.load<Texture>(url).then((tex) => {
            loading.delete(clip.id);
            if (cancelled || !app) return;
            if (!tex || tex.width === 0) { fail(); return; }
            const sp = new Sprite(tex);
            sp.anchor.set(0.5, 0.5);
            sp.visible = false;
            sprites.set(clip.id, sp);
            a.stage.addChild(sp);
            a.stage.removeChild(ring); a.stage.addChild(ring); // ring stays on top
          }).catch(() => { loading.delete(clip.id); fail(); });
        };

        a.ticker.add(() => {
          if (!app || cancelled) return;
          const s = useStore.getState();
          const W = a.screen.width, H = a.screen.height;
          const active = clipsAtTime(s.project, s.playhead);
          const hasVideo = active.some((c) => c.type === 'video');
          const chars = hasVideo ? [] : active.filter((c) => c.type === 'character');
          const liveIds = new Set(chars.map((c) => c.id));
          for (const [id, sp] of sprites) if (!liveIds.has(id)) sp.visible = false;
          ring.clear();
          for (const clip of chars) {
            const asset = s.project.assets.find((x) => x.id === clip.assetId);
            if (!asset) continue;
            ensureSprite(clip, asset);
            const sp = sprites.get(clip.id);
            if (!sp || !sp.texture || sp.texture.width === 0) continue;
            const vp = sampleTransformProps(clip, s.playhead);
            const bt = bodyPoseTransform(sampleClipPose(clip, s.playhead));
            const dispH = H * 0.46 * vp.scale * bt.scale;
            const dispW = dispH * (sp.texture.width / sp.texture.height);
            const k = dispH / 175; // rig design units → px (175 ≈ full-body span)
            const leftPct = (18 + ((clip.start * 13) % 52)) / 100;
            sp.width = dispW;
            sp.height = dispH;
            if (vp.flipX) sp.scale.x = -Math.abs(sp.scale.x);
            sp.x = W * leftPct + dispW / 2 + vp.x + bt.dx * k;
            sp.y = H * 0.96 - dispH / 2 + vp.y + bt.dy * k;
            sp.rotation = ((vp.rotation + bt.rotation) * Math.PI) / 180;
            sp.alpha = vp.opacity;
            sp.visible = true;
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
