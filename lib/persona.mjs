/**
 * Layer 2 — personal brain.md and proposal service.
 * Depends on atomic-file + locations; the rules engine is injected (DI).
 */
import { fileExists, readTextFile, removeFile, writeTextAtomic } from './atomic-file.mjs';
import { BUNDLED_PERSONA_PATH, brainProposalFile, personalBrainFile } from './locations.mjs';

export function createPersonaService({ engine, now = () => new Date().toISOString() }) {
  /**
   * Give every user their own personal brain.md.
   * On first run (missing or empty) copy the bundled seed to $DSH_HOME/brain.md.
   * Never overwrite a non-empty living brain, and never copy it back into a repo.
   * The "keep / copy_seed / fallback" decision is made by the Rust engine.
   */
  function ensurePersonalBrain(dshHome) {
    const living = personalBrainFile(dshHome);
    const livingRaw = readTextFile(living);
    const seedRaw = readTextFile(BUNDLED_PERSONA_PATH);
    const plan = engine.call({ op: 'persona_seed_plan', living: livingRaw, seed: seedRaw });
    if (!plan.ok) return BUNDLED_PERSONA_PATH;
    if (plan.action === 'keep') return living;
    if (plan.action !== 'copy_seed') return BUNDLED_PERSONA_PATH;
    try {
      writeTextAtomic(living, seedRaw);
      return living;
    } catch {
      return BUNDLED_PERSONA_PATH;
    }
  }

  /** Resolve the living persona path: $DSH_HOME/brain.md if non-empty, else the bundled seed. */
  function activePersonaPath(dshHome) {
    const living = personalBrainFile(dshHome);
    const raw = readTextFile(living);
    const result = engine.call({ op: 'persona_source', living: raw });
    return result.ok && result.source === 'living' ? living : BUNDLED_PERSONA_PATH;
  }

  /** Build the context section injected for every DSH conversation. */
  function buildPersonaContext(dshHome) {
    const livingRaw = readTextFile(personalBrainFile(dshHome));
    const seedRaw = readTextFile(BUNDLED_PERSONA_PATH);
    const result = engine.call({ op: 'persona_context', living: livingRaw, seed: seedRaw });
    if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot build persona context');
    return result.text;
  }

  function personaInfo(dshHome) {
    const living = personalBrainFile(dshHome);
    const result = engine.call({
      op: 'persona_info',
      living: readTextFile(living),
      seed: readTextFile(BUNDLED_PERSONA_PATH),
    });
    const source = result.ok ? result.personaSource : 'bundled';
    return {
      personaSource: source,
      personaPath: source === 'living' ? living : BUNDLED_PERSONA_PATH,
      personaText: result.ok ? result.personaText : '',
    };
  }

  function readBrainProposal(dshHome) {
    try {
      const file = brainProposalFile(dshHome);
      if (!fileExists(file)) return null;
      const raw = JSON.parse(readTextFile(file));
      const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
      if (text === '') return null;
      return {
        text: text.slice(0, 2000),
        reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 300) : '',
        proposedAt: typeof raw.proposedAt === 'string' ? raw.proposedAt : null,
      };
    } catch {
      return null;
    }
  }

  function writeBrainProposal(dshHome, proposal) {
    writeTextAtomic(brainProposalFile(dshHome), `${JSON.stringify(proposal, null, 2)}\n`);
  }

  function clearBrainProposal(dshHome) {
    removeFile(brainProposalFile(dshHome));
  }

  /** Append a pending brain proposal to the personal brain.md after user approval. */
  function approveBrainProposal(dshHome) {
    const proposal = readBrainProposal(dshHome);
    if (!proposal) {
      const error = new Error('no pending brain proposal');
      error.status = 404;
      throw error;
    }
    ensurePersonalBrain(dshHome);
    const living = personalBrainFile(dshHome);
    let current = readTextFile(living);
    if (current.trim() === '') current = readTextFile(BUNDLED_PERSONA_PATH);
    const next = `${current.trimEnd()}\n\n${proposal.text.trim()}\n`;
    writeTextAtomic(living, next);
    clearBrainProposal(dshHome);
    return { savedAt: now(), text: proposal.text };
  }

  return {
    ensurePersonalBrain,
    activePersonaPath,
    buildPersonaContext,
    personaInfo,
    readBrainProposal,
    writeBrainProposal,
    clearBrainProposal,
    approveBrainProposal,
  };
}
