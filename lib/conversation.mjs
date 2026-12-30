/**
 * Layer 3 — conversation context service.
 * Composes persona + compact state summary + tool guidance; receives lower
 * services via DI and does not import storage, HTTP, or WASM directly.
 */
export function createConversationService({ engine, stateStore, persona, now = () => new Date().toISOString() }) {
  /** Persona + compact current state + tool guidance, injected for conversations. */
  function buildConversationContext(dshHome) {
    const state = stateStore.readState(dshHome);
    if (state.settings.injectPersona === false) return '';
    const parts = [persona.buildPersonaContext(dshHome)];
    const summary = engine.call({ op: 'context_summary', state, now: now() });
    if (summary.ok && summary.text) parts.push(summary.text);
    return parts.join('\n\n');
  }

  return { buildConversationContext };
}
