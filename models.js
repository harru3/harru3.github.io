/* =========================================================
   3D MODEL BOXES (projects page)
   Each <div class="media model" data-model="models/x.glb"> becomes
   a spin-able 3D view once that .glb file is in the models folder.
   Until then it shows a link to the Onshape document instead.
   ========================================================= */
const AUTO_ROTATE = true;          // slowly spin the model when nobody is touching it
const ROTATE_SPEED = '20deg';      // how fast it spins (per second)
const MODEL_VIEWER_URL =
  'https://unpkg.com/@google/model-viewer@3.5.0/dist/model-viewer.min.js';

/* ========================================================= */

let viewerLoaded = null;
function loadViewer() {
  if (!viewerLoaded) {
    viewerLoaded = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.type = 'module';
      s.src = MODEL_VIEWER_URL;
      s.onload = resolve;
      s.onerror = reject;
      document.head.append(s);
    });
  }
  return viewerLoaded;
}

function showOnshapeLink(box) {
  const a = document.createElement('a');
  a.className = 'model-link';
  a.href = box.dataset.onshape;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'view 3D model in Onshape ↗';
  box.replaceChildren(a);
}

document.querySelectorAll('.model').forEach(async box => {
  showOnshapeLink(box);
  try {
    const res = await fetch(box.dataset.model, { method: 'HEAD' });
    if (!res.ok) return;
    await loadViewer();
    const mv = document.createElement('model-viewer');
    mv.setAttribute('src', box.dataset.model);
    mv.setAttribute('camera-controls', '');
    mv.setAttribute('touch-action', 'pan-y');
    mv.setAttribute('interaction-prompt', 'none');
    if (AUTO_ROTATE) {
      mv.setAttribute('auto-rotate', '');
      mv.setAttribute('rotation-per-second', ROTATE_SPEED);
    }
    box.replaceChildren(mv);
    box.classList.add('has-model');
  } catch {
    // no model file (or opened straight from disk) — keep the Onshape link
  }
});
