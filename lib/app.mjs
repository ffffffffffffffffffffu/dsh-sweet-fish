/**
 * Layer 5 — composition root.
 * The only module that wires the WASM engine into persistence services,
 * conversation/meta/tool application layers and the HTTP adapter. Lower
 * layers never import this file, so the dependency graph stays acyclic.
 */
import { randomUUID } from 'node:crypto';
import { createEngine } from '../engine/bridge.mjs';
import { createApiHandler } from './http-api.mjs';
import { createConversationService } from './conversation.mjs';
import { API_PREFIX, ENGINE_WASM_PATH, PACKAGE_INFO, stateFile } from './locations.mjs';
import { createMetaBuilder } from './meta.mjs';
import { createPersonaService } from './persona.mjs';
import { createStateStore } from './state-store.mjs';
import { createToolDefinitions, registerTools } from './tools.mjs';

export function createApp({ wasmPath = ENGINE_WASM_PATH } = {}) {
  const now = () => new Date().toISOString();
  let engine;
  try {
    engine = createEngine(wasmPath);
  } catch (error) {
    throw new Error(`dsh-sweet-fish: Rust rules engine failed to load from ${wasmPath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const stateStore = createStateStore({ engine, now });
  const persona = createPersonaService({ engine, now });
  const conversation = createConversationService({ engine, stateStore, persona, now });
  const buildMeta = createMetaBuilder({ engine, persona, packageInfo: PACKAGE_INFO, stateFile });
  const toolDefinitions = createToolDefinitions({
    rules: engine,
    runMutation: (request) => stateStore.runMutation(undefined, request),
    proposeBrain: (proposal) => persona.writeBrainProposal(undefined, proposal),
    now,
    newId: randomUUID,
  });
  const handleApi = createApiHandler({
    stateStore,
    persona,
    buildMeta,
    packageVersion: PACKAGE_INFO.version,
    now,
    newId: randomUUID,
    apiPrefix: API_PREFIX,
  });

  return {
    apiPrefix: API_PREFIX,
    moods: engine.moods,
    memoryKinds: engine.memoryKinds,
    traits: engine.traits,
    settings: engine.settings,
    stateFile,
    engine,
    stateStore,
    persona,
    conversation,
    buildMeta,
    toolDefinitions,
    handleApi,
    registerTools(ctx) {
      registerTools(ctx, toolDefinitions);
    },
    ensurePersonalBrain: persona.ensurePersonalBrain,
    activePersonaPath: persona.activePersonaPath,
    buildPersonaContext: persona.buildPersonaContext,
    buildConversationContext: conversation.buildConversationContext,
    normalizeState: stateStore.normalizeState,
    readState: stateStore.readState,
    approveBrainProposal: persona.approveBrainProposal,
  };
}
