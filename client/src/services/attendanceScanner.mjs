const delay = (milliseconds, signal) => new Promise(resolve => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, milliseconds);
  signal?.addEventListener('abort', done, { once: true });
});
export function createAttendanceScanner({ scanner, transport, onState, wait = delay }) {
  let epoch = 0, abort, running, station, pending, desired = false;
  const emit = value => onState(value);
  const current = (generation, signal) => generation === epoch && !signal.aborted && desired;
  const close = async token => { if (token) { try { await transport.close(token); } catch { } } };
  async function start({ recover = false } = {}) {
    if (running) return running;
    // pending is always cleared by the error/finally handlers now,
    // but clear defensively in case of edge cases.
    if (pending) pending = null;
    desired = true;
    const generation = ++epoch;
    abort = new AbortController();
    const signal = abort.signal;
    running = (async () => {
      try {
        emit({ phase: 'initializing', message: recover ? 'Recovering scanner...' : 'Checking scanner and identification service...' });
        if (recover) await scanner.recover({ signal });
        const policy = await transport.capabilities(signal);
        if (!current(generation, signal)) return;
        await scanner.runSession({ signal, requireLock: true }, async handle => {
          if (!current(generation, signal)) return;
          emit({ phase: 'initializing', device: handle.device, message: 'MFS500 connected and initialized.' });
          if (!policy.identificationAvailable) {
            emit({
              phase: 'paused', code: 'IDENTIFICATION_UNAVAILABLE', device: handle.device,
              message: 'Automatic attendance unavailable. ' + policy.reason
            });
            return;
          }
          const opened = await transport.open(signal);
          if (!current(generation, signal)) { await close(opened.stationToken); return; }
          station = opened.stationToken;
          let candidates = [];
          if (typeof transport.candidates === 'function') {
            candidates = await transport.candidates(signal).catch(() => []);
          }
          let needsDeviceReset = false;
          while (current(generation, signal)) {
            let capture;
            try {
              const [, challenge] = await Promise.all([
                needsDeviceReset
                  ? (async () => {
                      emit({ phase: 'rearming', device: handle.device, message: 'Reinitializing scanner for the next finger...' });
                      await handle.reinitialize();
                      needsDeviceReset = false;
                    })()
                  : Promise.resolve(),
                transport.challenge(station, signal),
              ]);
              if (!current(generation, signal)) break;
              emit({ phase: 'capturing', device: handle.device, message: 'Ready - place your finger.' });
              needsDeviceReset = true;
              capture = await handle.captureTemplate();
              if (!current(generation, signal)) break;
              emit({ phase: 'identifying', device: handle.device, message: 'Identifying member...' });

              if (typeof transport.candidates === 'function' && (!candidates || candidates.length === 0)) {
                candidates = await transport.candidates(signal).catch(() => []);
              }

              if (candidates && candidates.length > 0) {
                let match = null;
                let comparisons = 0;
                const startMatch = Date.now();
                const matchAbort = new AbortController();
                const onOuterAbort = () => matchAbort.abort();
                signal?.addEventListener('abort', onOuterAbort, { once: true });
                const BATCH_SIZE = 10;
                try {
                  for (let i = 0; i < candidates.length && !match && current(generation, signal); i += BATCH_SIZE) {
                    const batch = candidates.slice(i, i + BATCH_SIZE);
                    await Promise.all(batch.map(async (candidate) => {
                      if (match || matchAbort.signal.aborted) return;
                      comparisons += 1;
                      try {
                        const check = await scanner.verify({
                          probeTemplate: capture.templateBase64,
                          galleryTemplate: candidate.galleryTemplate,
                          templateFormat: 'FMR_V2005',
                          signal: matchAbort.signal,
                        });
                        if (check && check.matched && !match) {
                          match = candidate;
                          matchAbort.abort();
                        }
                      } catch (vErr) {
                        if (vErr?.code === 'CAPTURE_CANCELLED' || matchAbort.signal.aborted) return;
                        if (['DEVICE_DISCONNECTED', 'SERVICE_UNAVAILABLE'].includes(vErr?.code)) throw vErr;
                      }
                    }));
                  }
                } finally {
                  signal?.removeEventListener('abort', onOuterAbort);
                }
                capture = null;
                if (!current(generation, signal)) break;
                if (!match) {
                  emit({ phase: 'result', code: 'UNKNOWN_FINGERPRINT', message: 'Fingerprint is not recognized. No attendance recorded.' });
                  await wait(policy.rearmSeconds * 1000, signal);
                  continue;
                }
                // Move matched candidate to front (MRU) so frequent punchers match immediately
                const matchIdx = candidates.indexOf(match);
                if (matchIdx > 0) {
                  candidates.splice(matchIdx, 1);
                  candidates.unshift(match);
                }
                emit({ phase: 'recording', device: handle.device, message: 'Confirming attendance with the server...' });
                pending = {
                  stationToken: station,
                  verificationToken: challenge.verificationToken,
                  eventId: challenge.eventId,
                  matchedMemberId: match.memberId,
                  matchedEnrollmentReference: match.enrollmentReference,
                  diagnostics: { comparisons, elapsedMs: Date.now() - startMatch },
                };
              } else {
                await transport.identify(station, challenge.verificationToken, capture, signal);
                capture = null;
                if (!current(generation, signal)) break;
                emit({ phase: 'recording', device: handle.device, message: 'Confirming attendance with the server...' });
                pending = { stationToken: station, verificationToken: challenge.verificationToken, eventId: challenge.eventId };
              }

              let result;
              try {
                result = await transport.record(pending, signal);
              } catch (recErr) {
                if (pending.matchedMemberId && recErr.response?.status === 400 && recErr.response?.data?.code === 'INVALID_REQUEST') {
                  await transport.identify(station, challenge.verificationToken, {
                    matchedMemberId: pending.matchedMemberId,
                    matchedEnrollmentReference: pending.matchedEnrollmentReference,
                    diagnostics: pending.diagnostics,
                  }, signal);
                  pending = { stationToken: station, verificationToken: challenge.verificationToken, eventId: challenge.eventId };
                  result = await transport.record(pending, signal);
                } else {
                  throw recErr;
                }
              }
              pending = null;
              if (!current(generation, signal)) break;
              emit({ phase: 'result', device: handle.device, result, message: result.message });
              if (result.action === 'review') return;
              await wait(policy.rearmSeconds * 1000, signal);
              if (current(generation, signal)) emit({ phase: 'rearming', device: handle.device, message: 'Remove your finger. Preparing for the next member...' });
            } catch (error) {
              capture = null;
              if (!current(generation, signal)) break;
              const errData = error.response?.data || {};
              const code = errData.code || error.code;
              const msg = (error.message || '').toLowerCase();

              // 1. Silent capture timeout: No one placed a finger in this cycle.
              // Keep monitoring punches continuously with NO time limit and NO popup!
              if (
                code === 'CAPTURE_TIMEOUT' ||
                code === 'SERVICE_TIMEOUT' ||
                msg.includes('-2019') ||
                msg.includes('capture timed out') ||
                msg.includes('no finger detected')
              ) {
                needsDeviceReset = false;
                await wait(200, signal);
                continue;
              }

              // 2. Station session expired during long idle: silently refresh station token
              if (code === 'STATION_INACTIVE' || code === 'INVALID_SESSION') {
                try {
                  const refreshed = await transport.open(signal);
                  if (refreshed?.stationToken) {
                    station = refreshed.stationToken;
                    continue;
                  }
                } catch { }
              }

              // 3. If the server responded (any HTTP status), this is a known state —
              // the record either failed cleanly or succeeded. Clear pending and show feedback.
              if (error.response) {
                pending = null;
                emit({
                  phase: 'result',
                  code,
                  message: errData.error || error.message,
                  member: errData.member || null,
                  membership: errData.membership || null,
                  isExpired: errData.isExpired || false,
                  errorData: errData,
                });
                await wait(policy.rearmSeconds * 1000, signal);
                continue;
              }

              // 4. Device physically disconnected or service down: propagate to outer catch
              if (['DEVICE_DISCONNECTED', 'SERVICE_UNAVAILABLE'].includes(code)) throw error;

              // 5. For other transient errors, reset and continue monitoring without dying
              pending = null;
              await wait(1000, signal);
              continue;
            }
          }
        });
      } catch (error) {
        if (current(generation, signal)) {
          const code = error.response?.data?.code || error.code;
          // Always clear pending — the record endpoint is idempotent via eventId,
          // so a fresh scan cycle is always safe. This prevents deadlocks.
          pending = null;
          emit({
            phase: ['DEVICE_DISCONNECTED', 'SERVICE_UNAVAILABLE'].includes(code) ? 'disconnected' : 'error',
            code,
            pendingConfirmation: false,
            message: error.response?.data?.error || error.message || 'An unexpected error occurred. The scanner will restart.',
          });
        }
      } finally {
        pending = null;
        const token = station; station = null; await close(token);
        running = null;
      }
    })();
    return running;
  }
  async function stop(message = 'Scanning paused.') {
    desired = false; epoch += 1; abort?.abort();
    const token = station; station = null;
    // A committed result can still be fetched idempotently; cancellation blocks unsaved writes.
    emit({ phase: 'paused', pendingConfirmation: !!pending, message });
    await close(token);
    if (running) await running;
  }
  async function confirmRemoval() {
    if (!station) { emit({ phase: 'paused', message: 'Resume scanning before confirming finger removal.' }); return; }
    await transport.rearm(station);
  }
  async function retryConfirmation() {
    if (!pending) return;
    const attempt = pending;
    const generation = epoch;
    try {
      const result = await transport.record(attempt);
      pending = null;
      const token = station; station = null; await close(token);
      if (generation === epoch) emit({ phase: 'result', result, message: result.message + '. Press Resume to continue.' });
    } catch (error) {
      if (generation === epoch) emit({ phase: 'error', pendingConfirmation: true, message: 'Attendance is still not confirmed. ' + (error.response?.data?.error || error.message) });
    }
  }
  async function discardPending() {
    pending = null;
    await stop('Scanning paused. Review recent events before resuming.');
    emit({ phase: 'paused', pendingConfirmation: false, message: 'Scanning paused. Ready to resume.' });
  }
  return { start, stop, confirmRemoval, retryConfirmation, discardPending };
}
