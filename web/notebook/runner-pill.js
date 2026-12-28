// How the page's interpreters run, where the page says it. Nothing here selects or disables an interpreter.

/** The one line shown while an interpreter runs in a plain worker because the sandbox's page couldn't be had. */
export const PLAIN_LINE = 'Running without the sandbox (offline)';
/** Whether `worker` is there in the sandbox's place: a RunnerWorker's plain worker (`inner`), or one made after it (`gaveUp`). */
export const givenUp = (worker) => !!worker && (!!worker.gaveUp || (!!worker.frame && !!worker.inner));

/** …and while an interpreter can't reach the files of the cocalc.ai project its notebook is in (web/worker.ts projectFiles). */
export const AWAY_LINE = "Python can't reach this project's files in this browser";

/** That line, before `before` in `mount` (else fixed at the page's corner): out of the flow, so nothing moves for it. */
function plainLine(mount, before) {
  const line = document.createElement('span');
  line.className = 'runner-plain';
  line.setAttribute('role', 'status');
  line.hidden = true;
  if (mount === document.body) line.style.cssText = 'position:fixed;bottom:4px;right:16px;z-index:999;font:12px system-ui;color:CanvasText;background:Canvas;padding:1px 6px;border-radius:4px';
  mount.insertBefore(line, before);
  return (text) => { if (line.textContent !== text) { line.hidden = !text; line.textContent = text; } };
}

/** Watches interpreters: the lines above, always; and, behind the ?runner-info=1 flag, the No sandbox button. */
export function createRunnerPill({ mount = document.body, before = null, enabled = new URLSearchParams(location.search).get('runner-info') === '1' } = {}) {
  const show = plainLine(mount, before), pill = enabled ? createPill(mount) : null, observed = new Map();
  const refresh = () => {
    const plain = [...observed].filter(([kernel, sandboxed]) => kernel.ready && kernel.worker && !sandboxed(kernel.worker));
    show(plain.some(([kernel]) => givenUp(kernel.worker.raw ?? kernel.worker)) ? PLAIN_LINE : [...observed].some(([kernel]) => kernel.projectAway) ? AWAY_LINE : '');
    pill?.(plain.length > 0);
  };
  return {
    refresh,
    /** Observe actual ready workers, including a RunnerWorker's plain-worker fallback. */
    watch(kernel, sandboxed) {
      observed.set(kernel, sandboxed);
      const off = [kernel.on('ready', refresh), kernel.on('restart', refresh)];
      refresh();
      return () => { for (const stop of off) stop(); observed.delete(kernel); refresh(); };
    },
  };
}

function createPill(mount) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'No sandbox';
  button.title = 'About this browser’s code runner';
  button.setAttribute('aria-haspopup', 'dialog');
  button.hidden = true;
  button.style.cssText = 'border:1px solid #b98928;border-radius:999px;background:#fff0c9;color:#513600;padding:3px 10px;font:12px system-ui;cursor:pointer;white-space:nowrap';
  if (mount === document.body) button.style.cssText += ';position:fixed;bottom:16px;right:16px;z-index:1000';
  mount.append(button);
  let dialog;
  button.onclick = () => {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.setAttribute('aria-label', 'About the code sandbox');
      dialog.style.cssText = 'max-width:430px;border:1px solid #888;border-radius:12px;padding:24px;font:16px/1.5 system-ui;color:CanvasText;background:Canvas';
      const title = document.createElement('h2'); title.textContent = 'The sandbox didn\'t start'; title.style.marginTop = '0';
      const first = document.createElement('p');
      first.textContent = 'Code is running without the extra browser sandbox, so this layer of defense in depth is off. Your own code is fine to run.';
      const next = document.createElement('p');
      next.textContent = 'Chrome, Edge, Firefox and Safari all support the sandbox, so reloading the page may start it. A sandbox on a separate domain is coming.';
      const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Got it'; close.onclick = () => dialog.close();
      dialog.append(title, first, next, close); document.body.append(dialog);
    }
    if (!dialog.open) dialog.showModal();
  };
  return (plain) => {
    button.hidden = !plain;
    if (!plain && dialog?.open) dialog.close();
  };
}
