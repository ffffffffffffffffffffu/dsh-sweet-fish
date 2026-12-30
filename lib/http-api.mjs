/**
 * Layer 4 — HTTP transport adapter.
 * No Node module imports and no direct engine/fs access: it maps HTTP routes
 * onto injected stateStore/persona services and buildMeta/now/newId.
 */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sameOrigin(req) {
  const headers = req.headers || {};
  const site = headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return false;
  const origin = headers.origin;
  if (origin === undefined || origin === '') return true;
  try {
    return new URL(origin).host === headers.host;
  } catch {
    return false;
  }
}

function isJsonRequest(req) {
  return String(req.headers?.['content-type'] || '').toLowerCase().startsWith('application/json');
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > limit) {
        const error = new Error('payload too large');
        error.status = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text === '' ? {} : JSON.parse(text));
      } catch {
        const error = new Error('invalid json');
        error.status = 400;
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

export function createApiHandler({
  stateStore,
  persona,
  buildMeta,
  packageVersion,
  now = () => new Date().toISOString(),
  newId,
  apiPrefix = '/api/sweet-fish',
}) {
  function sendState(res, dshHome, state, extra = {}) {
    sendJson(res, 200, { ok: true, state, meta: buildMeta(dshHome), ...extra });
  }

  function applyOperation(res, dshHome, request) {
    let result;
    try {
      result = stateStore.runMutation(dshHome, request);
    } catch (error) {
      if (Number.isInteger(error?.status)) {
        return sendJson(res, error.status, { ok: false, error: String(error.message || error) });
      }
      throw error;
    }
    const extra = result.createdId === undefined ? {} : { createdId: result.createdId };
    sendState(res, dshHome, result.state, extra);
  }

  return async function handleApi(req, res, dshHome) {
    const rawUrl = typeof req.url === 'string' ? req.url : '/';
    const pathname = rawUrl.split('?')[0];
    const route = pathname.startsWith(apiPrefix) ? pathname.slice(apiPrefix.length) || '/' : '/';
    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' });
    if (req.method === 'POST' && !isJsonRequest(req)) return sendJson(res, 415, { ok: false, error: 'application/json required' });
    try {
      const current = now();
      if (req.method === 'GET' && route === '/state') {
        return sendState(res, dshHome, stateStore.getState(dshHome, current));
      }
      if (req.method === 'POST' && route === '/settings') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, { op: 'state_update_settings', body, now: current });
      }
      if (req.method === 'POST' && route === '/emotion/checkin') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, { op: 'state_checkin_emotion', body, now: current });
      }
      if (req.method === 'POST' && route === '/memories') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, {
          op: 'state_create_memory',
          body,
          now: current,
          newId: newId(),
        });
      }
      if (req.method === 'POST' && route === '/memories/update') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, { op: 'state_update_memory', body, now: current });
      }
      if (req.method === 'POST' && route === '/memories/recall') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, { op: 'state_recall_memory', body, now: current });
      }
      if (req.method === 'POST' && route === '/memories/delete') {
        const body = await readJsonBody(req);
        return applyOperation(res, dshHome, { op: 'state_delete_memory', body, now: current });
      }
      if (req.method === 'POST' && route === '/brain/proposal/approve') {
        await readJsonBody(req);
        persona.approveBrainProposal(dshHome);
        return sendState(res, dshHome, stateStore.peekState(dshHome, current), { brainSaved: true });
      }
      if (req.method === 'POST' && route === '/brain/proposal/discard') {
        await readJsonBody(req);
        persona.clearBrainProposal(dshHome);
        return sendState(res, dshHome, stateStore.peekState(dshHome, current));
      }
      if (req.method === 'GET' && route === '/export') {
        return sendJson(res, 200, {
          ok: true,
          exportedAt: current,
          version: packageVersion,
          state: stateStore.peekState(dshHome, current),
        });
      }
      return sendJson(res, 404, { ok: false, error: 'not found' });
    } catch (error) {
      return sendJson(res, Number.isInteger(error?.status) ? error.status : 500, { ok: false, error: String(error?.message || error) });
    }
  };
}
