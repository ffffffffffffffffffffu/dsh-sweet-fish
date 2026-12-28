/**
 * Host half of the Sweet Fish bundle.
 *
 * The Client half (client.js) draws the mascot. This half contributes the
 * bundled zero-start persona to DSH's system prompt. The bundled
 * persona/AGENT.md is the shipped seed; if the user has a non-empty
 * $DSH_HOME/AGENT.md, that living file takes precedence so the persona can
 * grow without touching the package. Nothing is ever written or overwritten.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const inject = ['systemPrompt'];

const BUNDLED_PERSONA = fileURLToPath(new URL('./persona/AGENT.md', import.meta.url));

function normalizePersona(raw) {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

function readPersonaFile(file) {
  try {
    return existsSync(file) ? normalizePersona(readFileSync(file, 'utf8')) : '';
  } catch {
    return '';
  }
}

/** Resolve the living persona path: $DSH_HOME/AGENT.md if non-empty, else the bundled seed. */
export function activePersonaPath(dshHome) {
  const home = typeof dshHome === 'string' && dshHome.trim() !== ''
    ? dshHome.trim()
    : (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
      ? process.env.DSH_HOME.trim()
      : path.join(homedir(), '.dsh'));
  const living = path.join(home, 'AGENT.md');
  return readPersonaFile(living) !== '' ? living : BUNDLED_PERSONA;
}

/** Build the context section injected for every DSH conversation. */
export function buildPersonaContext(dshHome) {
  const active = activePersonaPath(dshHome);
  const body = readPersonaFile(active) || readPersonaFile(BUNDLED_PERSONA);
  if (body === '') throw new Error('dsh-sweet-fish: bundled persona/AGENT.md is missing or empty');
  return [
    '## 人格设定（Sweet Fish）',
    '以下是 Sweet Fish 插件自带的、从零开始的初始人格；它是「你是谁、怎么说话、怎么做事」的起点，请照此和人相处，并在真实对话里慢慢成长：',
    '',
    body,
    '',
    '约束：人格设定只决定语气、风格与行事偏好，不改变安全规则、工具用法与任务事实；两者冲突时以安全规则和事实为准。',
  ].join('\n');
}

export function apply(ctx) {
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.context({
        name: 'sweet-fish:persona',
        order: 260,
        text: () => buildPersonaContext(),
      });
    } catch (error) {
      // Tolerate a duplicate registration if the loader mounts this plugin twice.
      if (error instanceof Error && error.message.includes('already registered')) return () => {};
      throw error;
    }
  }, 'dsh-sweet-fish: persona context');
}
