/**
 * Layer 3 — API meta builder.
 * Composes rule metadata, persona source, state path and pending proposal for
 * transport responses. No imports; all collaborators are injected.
 */
export function createMetaBuilder({ engine, persona, packageInfo, stateFile }) {
  return function buildMeta(dshHome) {
    return {
      version: packageInfo.version,
      dataPath: stateFile(dshHome),
      ...persona.personaInfo(dshHome),
      engine: engine.engineInfo,
      rules: {
        moods: Object.keys(engine.moods),
        memoryKinds: engine.memoryKinds,
        traits: engine.traits,
        settings: engine.settings,
      },
      brainProposal: persona.readBrainProposal(dshHome),
    };
  };
}
