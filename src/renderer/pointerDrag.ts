/**
 * Phase 11: pointer-based drag source helper.
 *
 * HTML5 drag-and-drop is the wrong tool for in-app drags (media card →
 * timeline, character card → timeline): it is awkward with Electron file
 * drops sharing the same events, and its ghost/landing semantics are
 * browser-controlled. These drags use plain pointer tracking instead —
 * the same approach the timeline clip drag and the preview character drag
 * already use — so they behave identically in Electron and the web build
 * and can be driven by the QA harnesses with real mouse events.
 */

export interface TimelineDropTarget { trackId: string; time: number }

/** Resolve a screen point to a timeline (track, time), or null when the
 * point is not over a track lane. Uses the Timeline's own geometry (the
 * same math as its timeFromEvent): lanes carry data-track-lane and the
 * scroll container carries data-px-per-sec; the 124px track-header column
 * precedes time 0. */
export function timelineTargetAt(clientX: number, clientY: number): TimelineDropTarget | null {
  const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  const lane = el?.closest?.('[data-track-lane]') as HTMLElement | null;
  if (!lane) return null;
  const scroll = lane.closest('[data-timeline-scroll]') as HTMLElement | null;
  if (!scroll) return null;
  const pps = parseFloat(scroll.getAttribute('data-px-per-sec') || '28') || 28;
  const rect = scroll.getBoundingClientRect();
  const time = (clientX - rect.left + scroll.scrollLeft - 124) / pps;
  return { trackId: lane.getAttribute('data-track-lane')!, time: Math.max(0, Math.round(time * 10) / 10) };
}

function setLaneHighlight(x: number, y: number) {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const lane = el?.closest?.('[data-track-lane]') as HTMLElement | null;
  document.querySelectorAll('[data-track-lane].nx-drop-hover').forEach(n => {
    if (n !== lane) n.classList.remove('nx-drop-hover');
  });
  if (lane) lane.classList.add('nx-drop-hover');
  return lane;
}

/**
 * Start a potential drag from a mousedown. Movement under the threshold
 * is a plain click (onClick still fires — the caller keeps its click
 * behaviour). Past the threshold a ghost chip follows the pointer; on
 * release over a timeline lane, onTimelineDrop fires with the target.
 */
export function startPointerDrag(
  e: { clientX: number; clientY: number; button: number; preventDefault?: () => void },
  opts: {
    label: string; thumbUrl?: string | null;
    onTimelineDrop: (t: TimelineDropTarget) => void;
    /** Fires once when the gesture becomes a real drag — e.g. a card in
     * the Character Studio / Asset Library switches to the Editor view so
     * the timeline exists under the continuing drag. */
    onDragStart?: () => void;
  },
): void {
  if (e.button !== 0) return;
  const startX = e.clientX; const startY = e.clientY;
  let ghost: HTMLDivElement | null = null;
  let dragging = false;
  const makeGhost = (x: number, y: number) => {
    ghost = document.createElement('div');
    ghost.setAttribute('data-drag-ghost', '1');
    ghost.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;display:flex;align-items:center;gap:8px;'
      + 'background:linear-gradient(135deg,#2A2160,#1B1440);border:1.5px solid #8B5CF6;border-radius:10px;'
      + 'padding:6px 10px;color:#fff;font-size:12px;font-weight:600;box-shadow:0 10px 30px rgba(0,0,0,.55);max-width:230px;';
    if (opts.thumbUrl) {
      const img = document.createElement('img');
      img.src = opts.thumbUrl;
      img.style.cssText = 'width:34px;height:34px;object-fit:cover;border-radius:6px;';
      ghost.appendChild(img);
    }
    const span = document.createElement('span');
    span.textContent = opts.label;
    span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    ghost.appendChild(span);
    document.body.appendChild(ghost);
    moveGhost(x, y);
  };
  const moveGhost = (x: number, y: number) => {
    if (ghost) ghost.style.transform = `translate(${x + 14}px, ${y + 12}px)`;
  };
  const onMove = (ev: MouseEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 7) return;
      dragging = true;
      if (opts.onDragStart) opts.onDragStart();
      makeGhost(ev.clientX, ev.clientY);
    }
    moveGhost(ev.clientX, ev.clientY);
    setLaneHighlight(ev.clientX, ev.clientY);
  };
  const cleanup = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    if (ghost) { ghost.remove(); ghost = null; }
    document.querySelectorAll('[data-track-lane].nx-drop-hover').forEach(n => n.classList.remove('nx-drop-hover'));
  };
  const onUp = (ev: MouseEvent) => {
    const wasDragging = dragging;
    const target = wasDragging ? timelineTargetAt(ev.clientX, ev.clientY) : null;
    cleanup();
    if (wasDragging && target) opts.onTimelineDrop(target);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}
