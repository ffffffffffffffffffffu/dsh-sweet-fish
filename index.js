/**
 * Host entry point for the Sweet Fish bundle — DSH adapter only.
 *
 * The layered composition lives in lib/app.mjs:
 *   locations / atomic-file  (OS + filesystem primitives)
 *     -> state-store / persona  (persistence services, engine injected)
 *       -> conversation / meta / tools  (application services)
 *         -> http-api  (HTTP transport adapter)
 *           -> app  (composition root)  ->  this file (DSH wiring + legacy exports)
 *
 * The mascot and panel are rendered by the Client half (client.js). Nothing
 * outside the Sweet Fish data directory and the personal brain file is written.
 */
import { createApp } from './lib/app.mjs';

export const inject = ['systemPrompt', 'webServer', 'tools'];

const app = createApp();

/** Compatibility exports consumed by tests/scripts; implemented by lib layers. */
export const MOODS = app.moods;
export const MEMORY_KINDS = app.memoryKinds;
export const ensurePersonalBrain = app.ensurePersonalBrain;
export const activePersonaPath = app.activePersonaPath;
export const buildPersonaContext = app.buildPersonaContext;
export const buildConversationContext = app.buildConversationContext;
export const normalizeState = app.normalizeState;
export const stateFile = app.stateFile;
export const readState = app.readState;
export const approveBrainProposal = app.approveBrainProposal;

export function apply(ctx) {
  try { app.ensurePersonalBrain(); } catch { /* fall back to bundled seed */ }
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.context({
        name: 'sweet-fish:persona',
        order: 260,
        text: () => app.buildConversationContext(),
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('already registered')) return () => {};
      throw error;
    }
  }, 'dsh-sweet-fish: persona context');

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: app.apiPrefix,
        handler: (req, res) => app.handleApi(req, res, undefined),
      }),
    'dsh-sweet-fish: local state API',
  );
  app.registerTools(ctx);
}
