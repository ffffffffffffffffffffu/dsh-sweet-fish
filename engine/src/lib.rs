//! Sweet Fish rules engine.
//!
//! The engine is a pure, deterministic rule layer compiled to WebAssembly:
//! every mood profile, limit, default, memory kind, trait id, setting key and
//! persona wrapper comes from `rules/default.json` (embedded at build time).
//! Filesystem I/O, Cordis/DSH hooks and HTTP framing stay in the JS host/UI.
//!
//! Wire protocol (JSON request -> JSON response):
//!   { "op": "...", "state": <normalized or raw state>, "body": <request body>,
//!     "now": "<ISO-8601 UTC>", "newId": "<uuid>" }
//!
//! Rust has no clock or random source on wasm32-unknown-unknown, so the host
//! supplies `now` and `newId` (file/uuid are platform services, not rules).
//! When omitted, deterministic fallbacks keep engine calls reproducible.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::cell::RefCell;
use std::collections::HashSet;
use std::sync::OnceLock;

const RULES_JSON: &str = include_str!("../rules/default.json");
const DEFAULT_NOW: &str = "1970-01-01T00:00:00.000Z";

/* ------------------------------------------------------------------ rules */

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct EngineRule {
    name: String,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Limits {
    max_memories: usize,
    max_emotion_history: usize,
    max_trait_history: usize,
    max_content_chars: usize,
    max_title_chars: usize,
    max_summary_chars: usize,
    max_tags: usize,
    max_tag_chars: usize,
    default_energy: f64,
    importance_min: f64,
    importance_max: f64,
    importance_default: f64,
    title_fallback_chars: usize,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PersonaRules {
    heading: String,
    intro: String,
    constraint: String,
    error: String,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GrowthRules {
    note_max_chars: usize,
    title_max_chars: usize,
}

#[derive(Deserialize, Serialize, Clone)]
struct FieldWeights {
    title: f64,
    tags: f64,
    content: f64,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RetrievalRules {
    recency_half_life_days: f64,
    field_weights: FieldWeights,
    importance_weight: f64,
    recall_weight: f64,
    recency_weight: f64,
    coverage_weight: f64,
    #[serde(default = "default_fuzzy_coverage_threshold")]
    fuzzy_coverage_threshold: f64,
    #[serde(default)]
    query_stopwords: Vec<String>,
    #[serde(default)]
    query_boundaries: Vec<String>,
    #[serde(default)]
    query_generic_words: Vec<String>,
}

fn default_fuzzy_coverage_threshold() -> f64 {
    0.6
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SummaryRules {
    heading: String,
    max_memories: usize,
    memory_title_chars: usize,
    memory_content_chars: usize,
    max_growth_history: usize,
    min_trait_confidence: f64,
    identity_note: String,
    relationship_guide: String,
    tools_guide: String,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Rules {
    version: u32,
    engine: EngineRule,
    limits: Limits,
    moods: Map<String, Value>,
    memory_kinds: Vec<String>,
    default_memory_kind: String,
    default_mood: String,
    memory_title_fallback: String,
    traits: Vec<String>,
    settings: Vec<String>,
    retrieval: RetrievalRules,
    growth: GrowthRules,
    summary: SummaryRules,
    persona: PersonaRules,
}

#[derive(Deserialize, Clone, Copy)]
struct MoodRule {
    valence: f64,
    arousal: f64,
}

fn rules() -> Result<&'static Rules, String> {
    static CELL: OnceLock<Result<Rules, String>> = OnceLock::new();
    match CELL.get_or_init(|| {
        serde_json::from_str::<Rules>(RULES_JSON).map_err(|error| format!("invalid rules: {error}"))
    }) {
        Ok(rules) => Ok(rules),
        Err(error) => Err(error.clone()),
    }
}

fn mood_rule(rules: &Rules, id: &str) -> Option<MoodRule> {
    rules
        .moods
        .get(id)
        .and_then(|value| serde_json::from_value::<MoodRule>(value.clone()).ok())
}

/* ------------------------------------------------------------------ state */

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Settings {
    show_mascot: bool,
    reduce_motion: bool,
    inject_persona: bool,
}

#[derive(Serialize, Deserialize, Clone)]
struct Trait {
    id: String,
    value: f64,
    confidence: f64,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Personality {
    stage: String,
    summary: String,
    traits: Vec<Trait>,
    history: Vec<Value>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CurrentEmotion {
    id: String,
    valence: f64,
    arousal: f64,
    energy: f64,
    updated_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct EmotionEvent {
    id: String,
    valence: f64,
    arousal: f64,
    energy: f64,
    at: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Emotion {
    current: CurrentEmotion,
    history: Vec<EmotionEvent>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Memory {
    id: String,
    title: String,
    content: String,
    kind: String,
    tags: Vec<String>,
    importance: i64,
    emotion: String,
    created_at: String,
    last_recalled_at: Option<String>,
    recall_count: i64,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct State {
    schema_version: u32,
    settings: Settings,
    personality: Personality,
    emotion: Emotion,
    memories: Vec<Memory>,
}

/* ------------------------------------------------------- JS-like helpers */

fn obj_field<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    value.as_object().and_then(|map| map.get(key))
}

fn opt_field<'a>(value: Option<&'a Value>, key: &str) -> Option<&'a Value> {
    value.and_then(|item| obj_field(item, key))
}

fn js_trim_ref(text: &str) -> &str {
    text.trim_matches(|ch: char| ch.is_whitespace() || ch == '\u{FEFF}')
}

fn js_trim(text: &str) -> String {
    js_trim_ref(text).to_string()
}

/// Slice by UTF-16 code units like JS `String.prototype.slice(0, max)` for the
/// normal (non-split-surrogate) case. Limits are generous enough that only
/// pathological astral characters at the exact boundary could differ.
fn js_slice(text: &str, max_units: usize) -> String {
    if max_units == 0 {
        return String::new();
    }
    // UTF-16 code units never exceed UTF-8 bytes, so this fast path is exact.
    if text.len() <= max_units {
        return text.to_string();
    }
    let mut used = 0usize;
    let mut out = String::new();
    for ch in text.chars() {
        let units = ch.len_utf16();
        if used + units > max_units {
            break;
        }
        out.push(ch);
        used += units;
    }
    out
}

/// `String(value ?? '').trim().slice(0, max)` without copying a string value
/// more than once.
fn normalize_trimmed(value: Option<&Value>, max_units: usize) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(text)) => js_slice(js_trim_ref(text), max_units),
        Some(other) => {
            let owned = js_to_string(other);
            js_slice(js_trim_ref(&owned), max_units)
        }
    }
}

/// `String(value ?? '').slice(0, max)` (no trim).
fn normalize_plain(value: Option<&Value>, max_units: usize) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(text)) => js_slice(text, max_units),
        Some(other) => js_slice(&js_to_string(other), max_units),
    }
}

fn js_to_string(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(number) => number.to_string(),
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| match item {
                Value::Null => String::new(),
                other => js_to_string(other),
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".to_string(),
    }
}

fn js_nullish_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(item) => js_to_string(item),
    }
}

fn js_to_number(value: Option<&Value>) -> f64 {
    match value {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(flag)) => {
            if *flag {
                1.0
            } else {
                0.0
            }
        }
        Some(Value::Number(number)) => number.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(text)) => {
            let trimmed = js_trim_ref(text);
            if trimmed.is_empty() {
                0.0
            } else {
                trimmed.parse::<f64>().unwrap_or(f64::NAN)
            }
        }
        Some(Value::Array(items)) => {
            if items.is_empty() {
                0.0
            } else if items.len() == 1 {
                js_to_number(items.first())
            } else {
                f64::NAN
            }
        }
        Some(Value::Object(_)) => f64::NAN,
    }
}

fn clamp(value: Option<&Value>, min: f64, max: f64, fallback: f64) -> f64 {
    let number = js_to_number(value);
    if !number.is_finite() {
        fallback
    } else {
        number.min(max).max(min)
    }
}

fn truncate_last<T>(items: &mut Vec<T>, max: usize) {
    if items.len() > max {
        let drop_count = items.len() - max;
        items.drain(0..drop_count);
    }
}

fn fnv1a64(bytes: &[u8], seed: u64) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64 ^ seed;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Deterministic UUID-shaped id used only when a caller omits `newId` (or a
/// stored memory has no id). The JS host supplies randomUUID for real writes.
fn deterministic_id(seed: &str) -> String {
    let a = fnv1a64(seed.as_bytes(), 0x9e37_79b9_7f4a_7c15);
    let b = fnv1a64(seed.as_bytes(), 0xbf58_476d_1ce4_e5b9);
    let mut bytes = [0u8; 16];
    bytes[..8].copy_from_slice(&a.to_le_bytes());
    bytes[8..].copy_from_slice(&b.to_le_bytes());
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

/* -------------------------------------------------------------- persona */

fn normalize_persona(raw: &str) -> String {
    let mut text = raw.strip_prefix('\u{FEFF}').unwrap_or(raw).to_string();
    loop {
        let Some(start) = text.find("<!--") else {
            break;
        };
        let Some(relative_end) = text[start + 4..].find("-->") else {
            break;
        };
        let end = start + 4 + relative_end + 3;
        text.replace_range(start..end, "");
    }
    js_trim(&text)
}

/* ----------------------------------------------------------- normalize */

fn default_state(rules: &Rules) -> State {
    let default_mood = mood_rule(rules, &rules.default_mood).unwrap_or(MoodRule {
        valence: 0.0,
        arousal: 0.0,
    });
    State {
        schema_version: 1,
        settings: Settings {
            show_mascot: true,
            reduce_motion: false,
            inject_persona: true,
        },
        personality: Personality {
            stage: "seed".to_string(),
            summary: String::new(),
            traits: rules
                .traits
                .iter()
                .map(|id| Trait {
                    id: id.clone(),
                    value: 0.5,
                    confidence: 0.0,
                })
                .collect(),
            history: Vec::new(),
        },
        emotion: Emotion {
            current: CurrentEmotion {
                id: rules.default_mood.clone(),
                valence: default_mood.valence,
                arousal: default_mood.arousal,
                energy: rules.limits.default_energy,
                updated_at: None,
            },
            history: Vec::new(),
        },
        memories: Vec::new(),
    }
}

fn normalize_tags(raw: Option<&Value>, rules: &Rules) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    if let Some(Value::Array(items)) = raw {
        for item in items {
            // Unlike content/title, tags use String(tag) directly: null -> "null".
            let tag = match item {
                Value::Null => js_slice("null", rules.limits.max_tag_chars),
                Value::String(text) => js_slice(js_trim_ref(text), rules.limits.max_tag_chars),
                other => {
                    let owned = js_to_string(other);
                    js_slice(js_trim_ref(&owned), rules.limits.max_tag_chars)
                }
            };
            if tag.is_empty() {
                continue;
            }
            if seen.insert(tag.clone()) {
                out.push(tag);
                if out.len() >= rules.limits.max_tags {
                    break;
                }
            }
        }
    }
    out
}

fn normalize_memory(raw: &Value, rules: &Rules, now: &str) -> Option<Memory> {
    if !raw.is_object() {
        return None;
    }
    let content = normalize_trimmed(obj_field(raw, "content"), rules.limits.max_content_chars);
    if content.is_empty() {
        return None;
    }
    let kind = match obj_field(raw, "kind").and_then(Value::as_str) {
        Some(value) if rules.memory_kinds.iter().any(|kind| kind == value) => value.to_string(),
        _ => rules.default_memory_kind.clone(),
    };
    let emotion = match obj_field(raw, "emotion").and_then(Value::as_str) {
        Some(value) if rules.moods.contains_key(value) => value.to_string(),
        _ => rules.default_mood.clone(),
    };
    let tags = normalize_tags(obj_field(raw, "tags"), rules);
    let created_at = match obj_field(raw, "createdAt") {
        Some(Value::String(text)) => text.clone(),
        _ => now.to_string(),
    };
    let mut title = match obj_field(raw, "title") {
        None | Some(Value::Null) => js_slice(&content, rules.limits.max_title_chars),
        value => normalize_trimmed(value, rules.limits.max_title_chars),
    };
    if title.is_empty() {
        title = rules.memory_title_fallback.clone();
    }
    let id = match obj_field(raw, "id").and_then(Value::as_str) {
        Some(value) if !value.is_empty() => value.to_string(),
        _ => deterministic_id(&format!("memory:{content}:{title}:{created_at}")),
    };
    let importance = clamp(
        obj_field(raw, "importance"),
        rules.limits.importance_min,
        rules.limits.importance_max,
        rules.limits.importance_default,
    )
    .round() as i64;
    let last_recalled_at = match obj_field(raw, "lastRecalledAt") {
        Some(Value::String(text)) => Some(text.clone()),
        _ => None,
    };
    let recall_number = js_to_number(obj_field(raw, "recallCount"));
    let recall_count = if !recall_number.is_finite() || recall_number <= 0.0 {
        0
    } else {
        recall_number.floor().min(i64::MAX as f64) as i64
    };
    Some(Memory {
        id,
        title,
        content,
        kind,
        tags,
        importance,
        emotion,
        created_at,
        last_recalled_at,
        recall_count,
    })
}

fn normalize_state(raw: Option<&Value>, rules: &Rules, now: &str) -> State {
    let mut state = default_state(rules);
    let Some(Value::Object(map)) = raw else {
        return state;
    };

    if let Some(Value::Object(settings)) = map.get("settings") {
        if let Some(value) = settings.get("showMascot").and_then(Value::as_bool) {
            state.settings.show_mascot = value;
        }
        if let Some(value) = settings.get("reduceMotion").and_then(Value::as_bool) {
            state.settings.reduce_motion = value;
        }
        if let Some(value) = settings.get("injectPersona").and_then(Value::as_bool) {
            state.settings.inject_persona = value;
        }
    }

    if let Some(Value::Object(personality)) = map.get("personality") {
        if let Some(stage) = personality.get("stage").and_then(Value::as_str) {
            if matches!(stage, "seed" | "forming" | "grown") {
                state.personality.stage = stage.to_string();
            }
        }
        state.personality.summary =
            normalize_plain(personality.get("summary"), rules.limits.max_summary_chars);
        let incoming = personality
            .get("traits")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        for trait_item in state.personality.traits.iter_mut() {
            let hit = incoming.iter().find(|item| {
                obj_field(item, "id").and_then(Value::as_str) == Some(trait_item.id.as_str())
            });
            if let Some(item) = hit {
                trait_item.value = clamp(obj_field(item, "value"), 0.0, 1.0, 0.5);
                trait_item.confidence = clamp(obj_field(item, "confidence"), 0.0, 1.0, 0.0);
            }
        }
        if let Some(Value::Array(history)) = personality.get("history") {
            let filtered: Vec<Value> = history
                .iter()
                .filter(|item| matches!(item, Value::Object(_) | Value::Array(_)))
                .cloned()
                .collect();
            let mut kept = filtered;
            truncate_last(&mut kept, rules.limits.max_trait_history);
            state.personality.history = kept;
        }
    }

    if let Some(Value::Object(emotion)) = map.get("emotion") {
        if let Some(Value::Object(current)) = emotion.get("current") {
            if let Some(id) = current.get("id").and_then(Value::as_str) {
                if let Some(reference) = mood_rule(rules, id) {
                    state.emotion.current = CurrentEmotion {
                        id: id.to_string(),
                        valence: clamp(current.get("valence"), -1.0, 1.0, reference.valence),
                        arousal: clamp(current.get("arousal"), 0.0, 1.0, reference.arousal),
                        energy: clamp(
                            current.get("energy"),
                            0.0,
                            1.0,
                            rules.limits.default_energy,
                        ),
                        updated_at: match current.get("updatedAt") {
                            Some(Value::String(text)) => Some(text.clone()),
                            _ => None,
                        },
                    };
                }
            }
        }
        if let Some(Value::Array(history)) = emotion.get("history") {
            let mut events: Vec<EmotionEvent> = Vec::new();
            for item in history {
                let Some(id) = obj_field(item, "id").and_then(Value::as_str) else {
                    continue;
                };
                let Some(reference) = mood_rule(rules, id) else {
                    continue;
                };
                events.push(EmotionEvent {
                    id: id.to_string(),
                    valence: clamp(obj_field(item, "valence"), -1.0, 1.0, reference.valence),
                    arousal: clamp(
                        obj_field(item, "arousal"),
                        0.0,
                        1.0,
                        reference.arousal,
                    ),
                    energy: clamp(
                        obj_field(item, "energy"),
                        0.0,
                        1.0,
                        rules.limits.default_energy,
                    ),
                    at: match obj_field(item, "at") {
                        Some(Value::String(text)) => text.clone(),
                        _ => now.to_string(),
                    },
                });
            }
            truncate_last(&mut events, rules.limits.max_emotion_history);
            state.emotion.history = events;
        }
    }

    if let Some(Value::Array(memories)) = map.get("memories") {
        let mut kept: Vec<Memory> = memories
            .iter()
            .filter_map(|item| normalize_memory(item, rules, now))
            .collect();
        truncate_last(&mut kept, rules.limits.max_memories);
        state.memories = kept;
    }

    state
}

/* ------------------------------------------------------------- operations */

fn set_setting(state: &mut State, key: &str, value: bool) {
    match key {
        "showMascot" => state.settings.show_mascot = value,
        "reduceMotion" => state.settings.reduce_motion = value,
        "injectPersona" => state.settings.inject_persona = value,
        _ => {}
    }
}

fn first_line(content: &str) -> &str {
    match content.find('\n') {
        Some(index) => {
            let end = if index > 0 && content.as_bytes()[index - 1] == b'\r' {
                index - 1
            } else {
                index
            };
            &content[..end]
        }
        None => content,
    }
}

fn engine_info(rules: &Rules) -> Value {
    json!({
        "name": rules.engine.name,
        "version": env!("CARGO_PKG_VERSION"),
        "ruleset": rules.version,
        "runtime": "wasm",
        "operations": [
            "rules",
            "engine_info",
            "normalize_state",
            "get_state",
            "update_settings",
            "checkin_emotion",
            "create_memory",
            "recall_memory",
            "delete_memory",
            "persona_seed_plan",
            "persona_source",
            "persona_info",
            "persona_context",
            "context_summary",
            "state_load",
            "state_get",
            "state_update_settings",
            "state_checkin_emotion",
            "state_create_memory",
            "state_recall_memory",
            "state_delete_memory",
            "state_search_memories",
            "state_recall_memories",
            "state_update_memory",
            "state_record_growth"
        ]
    })
}

/* -------------------------------------------------------- response types */

#[derive(Serialize)]
struct ErrorResponse<'a> {
    ok: bool,
    status: u16,
    error: &'a str,
}

#[derive(Serialize)]
struct StateResponse<'a> {
    ok: bool,
    state: &'a State,
    #[serde(rename = "createdId", skip_serializing_if = "Option::is_none")]
    created_id: Option<&'a str>,
}

#[derive(Serialize)]
struct RulesResponse<'a> {
    ok: bool,
    rules: &'a Rules,
    engine: Value,
}

#[derive(Serialize)]
struct EngineResponse {
    ok: bool,
    engine: Value,
}

#[derive(Serialize)]
struct ActionResponse {
    ok: bool,
    action: &'static str,
}

#[derive(Serialize)]
struct SourceResponse {
    ok: bool,
    source: &'static str,
}

#[derive(Serialize)]
struct PersonaInfoResponse {
    ok: bool,
    #[serde(rename = "personaSource")]
    persona_source: &'static str,
    #[serde(rename = "personaText")]
    persona_text: String,
}

#[derive(Serialize)]
struct TextResponse {
    ok: bool,
    text: String,
}

#[derive(Serialize)]
struct MemoryHit<'a> {
    #[serde(flatten)]
    memory: &'a Memory,
    score: f64,
}

#[derive(Serialize)]
struct MemorySearchResponse<'a> {
    ok: bool,
    memories: Vec<MemoryHit<'a>>,
    total: usize,
}

fn to_bytes<T: Serialize>(value: &T) -> Vec<u8> {
    serde_json::to_vec(value).unwrap_or_else(|_| {
        b"{\"ok\":false,\"status\":500,\"error\":\"serialize response\"}".to_vec()
    })
}

/// Serialize the state directly from the rule struct (no intermediate
/// serde_json::Value tree, which used to clone every memory string twice).
fn ok_state(state: &State) -> Vec<u8> {
    to_bytes(&StateResponse {
        ok: true,
        state,
        created_id: None,
    })
}

fn ok_state_created(state: &State, created_id: &str) -> Vec<u8> {
    to_bytes(&StateResponse {
        ok: true,
        state,
        created_id: Some(created_id),
    })
}

fn error_response(status: u16, message: &str) -> Vec<u8> {
    to_bytes(&ErrorResponse {
        ok: false,
        status,
        error: message,
    })
}

/* --------------------------------------------------- rule operations */

fn apply_update_settings(state: &mut State, body: Option<&Value>, rules: &Rules) -> bool {
    let mut changed = false;
    for key in &rules.settings {
        if let Some(value) = opt_field(body, key).and_then(Value::as_bool) {
            set_setting(state, key, value);
            changed = true;
        }
    }
    changed
}

fn apply_checkin_emotion(
    state: &mut State,
    body: Option<&Value>,
    rules: &Rules,
    now: &str,
) -> Result<(), &'static str> {
    let mood_name = opt_field(body, "mood")
        .and_then(Value::as_str)
        .unwrap_or("");
    let Some(mood) = mood_rule(rules, mood_name) else {
        return Err("unknown mood");
    };
    let energy = clamp(
        opt_field(body, "energy"),
        0.0,
        1.0,
        state.emotion.current.energy,
    );
    state.emotion.current = CurrentEmotion {
        id: mood_name.to_string(),
        valence: mood.valence,
        arousal: mood.arousal,
        energy,
        updated_at: Some(now.to_string()),
    };
    state.emotion.history.push(EmotionEvent {
        id: mood_name.to_string(),
        valence: mood.valence,
        arousal: mood.arousal,
        energy,
        at: now.to_string(),
    });
    truncate_last(&mut state.emotion.history, rules.limits.max_emotion_history);
    Ok(())
}

fn apply_create_memory(
    state: &mut State,
    body: Option<&Value>,
    rules: &Rules,
    now: &str,
    new_id: Option<&str>,
) -> Result<String, &'static str> {
    let content = normalize_trimmed(opt_field(body, "content"), rules.limits.max_content_chars);
    if content.is_empty() {
        return Err("memory content is required");
    }
    let mut title = normalize_trimmed(opt_field(body, "title"), rules.limits.max_title_chars);
    if title.is_empty() {
        title = js_slice(first_line(&content), rules.limits.title_fallback_chars);
    }
    let kind = match opt_field(body, "kind").and_then(Value::as_str) {
        Some(value) if rules.memory_kinds.iter().any(|kind| kind == value) => value.to_string(),
        _ => rules.default_memory_kind.clone(),
    };
    let tags = normalize_tags(opt_field(body, "tags"), rules);
    let importance = clamp(
        opt_field(body, "importance"),
        rules.limits.importance_min,
        rules.limits.importance_max,
        rules.limits.importance_default,
    )
    .round() as i64;
    let emotion = match opt_field(body, "emotion").and_then(Value::as_str) {
        Some(value) if rules.moods.contains_key(value) => value.to_string(),
        _ => {
            if state.emotion.current.id.is_empty() {
                rules.default_mood.clone()
            } else {
                state.emotion.current.id.clone()
            }
        }
    };
    let id = match new_id {
        Some(value) if !value.is_empty() => value.to_string(),
        _ => deterministic_id(&format!("create:{content}:{title}:{now}")),
    };
    let memory = Memory {
        id: id.clone(),
        title,
        content,
        kind,
        tags,
        importance,
        emotion,
        created_at: now.to_string(),
        last_recalled_at: None,
        recall_count: 0,
    };
    state.memories.push(memory);
    truncate_last(&mut state.memories, rules.limits.max_memories);
    Ok(id)
}

fn apply_recall_memory(
    state: &mut State,
    body: Option<&Value>,
    now: &str,
) -> Result<(), &'static str> {
    let Some(id) = opt_field(body, "id").and_then(Value::as_str) else {
        return Err("memory not found");
    };
    let Some(memory) = state.memories.iter_mut().find(|memory| memory.id == id) else {
        return Err("memory not found");
    };
    memory.recall_count = memory.recall_count.saturating_add(1);
    memory.last_recalled_at = Some(now.to_string());
    Ok(())
}

fn apply_delete_memory(
    state: &mut State,
    body: Option<&Value>,
) -> Result<(), &'static str> {
    let Some(id) = opt_field(body, "id").and_then(Value::as_str) else {
        return Err("memory not found");
    };
    let before = state.memories.len();
    state.memories.retain(|memory| memory.id != id);
    if state.memories.len() == before {
        return Err("memory not found");
    }
    // A grounded growth note must not keep citing a memory that no longer
    // exists. Drop the deleted id from sourceMemoryIds (and drop the key when
    // no sources remain) so the summary's "基于 N 条记忆" stays truthful.
    for entry in &mut state.personality.history {
        let Some(object) = entry.as_object_mut() else { continue };
        let remove_key = match object.get_mut("sourceMemoryIds") {
            Some(Value::Array(ids)) => {
                ids.retain(|value| value.as_str().map(|value| value != id).unwrap_or(true));
                ids.is_empty()
            }
            _ => false,
        };
        if remove_key {
            object.remove("sourceMemoryIds");
        }
    }
    Ok(())
}

fn apply_record_growth(
    state: &mut State,
    body: Option<&Value>,
    rules: &Rules,
    now: &str,
) -> Result<(), &'static str> {
    let note = normalize_trimmed(opt_field(body, "note"), rules.growth.note_max_chars);
    if note.is_empty() {
        return Err("growth note is required");
    }
    // Generative-Agents-style reflection grounded in real memories: optional
    // memoryIds must point at memories that actually exist in this state.
    let mut source_memory_ids: Vec<String> = Vec::new();
    if let Some(Value::Array(items)) = opt_field(body, "memoryIds") {
        for item in items {
            let Some(id) = item.as_str() else { continue };
            let id = id.trim();
            if id.is_empty() {
                continue;
            }
            if !state.memories.iter().any(|memory| memory.id == id) {
                return Err("unknown memory id");
            }
            if source_memory_ids.len() < 20 && !source_memory_ids.iter().any(|known| known == id) {
                source_memory_ids.push(id.to_string());
            }
        }
    }
    let title = js_slice(&note, rules.growth.title_max_chars);
    let stage = match opt_field(body, "stage").and_then(Value::as_str) {
        Some(value) if matches!(value, "seed" | "forming" | "grown") => Some(value.to_string()),
        Some(_) => return Err("unknown stage"),
        None => None,
    };
    let summary = match opt_field(body, "summary") {
        None | Some(Value::Null) => None,
        Some(value) => Some(normalize_plain(Some(value), rules.limits.max_summary_chars)),
    };
    let trait_id = opt_field(body, "traitId")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty());
    let trait_delta = match opt_field(body, "traitDelta") {
        None | Some(Value::Null) => None,
        Some(value) => Some(clamp(Some(value), -1.0, 1.0, 0.0)),
    };
    let confidence_delta = match opt_field(body, "confidenceDelta") {
        None | Some(Value::Null) => None,
        Some(value) => Some(clamp(Some(value), -1.0, 1.0, 0.0)),
    };
    if let Some(id) = trait_id {
        if !rules.traits.iter().any(|trait_id| trait_id == id) {
            return Err("unknown trait");
        }
    }
    if let Some(stage) = stage {
        state.personality.stage = stage;
    } else if state.personality.stage == "seed" {
        state.personality.stage = "forming".to_string();
    }
    if let Some(summary) = summary {
        state.personality.summary = summary;
    }
    if let Some(id) = trait_id {
        if let Some(item) = state.personality.traits.iter_mut().find(|trait_item| trait_item.id == id) {
            if let Some(delta) = trait_delta {
                item.value = (item.value + delta).min(1.0).max(0.0);
            }
            if let Some(delta) = confidence_delta {
                item.confidence = (item.confidence + delta).min(1.0).max(0.0);
            }
        }
    }
    let mut entry = Map::new();
    entry.insert("at".to_string(), Value::String(now.to_string()));
    entry.insert("title".to_string(), Value::String(title));
    entry.insert("note".to_string(), Value::String(note));
    if !source_memory_ids.is_empty() {
        entry.insert(
            "sourceMemoryIds".to_string(),
            Value::Array(source_memory_ids.into_iter().map(Value::String).collect()),
        );
    }
    state.personality.history.push(Value::Object(entry));
    truncate_last(&mut state.personality.history, rules.limits.max_trait_history);
    Ok(())
}

fn apply_update_memory(
    state: &mut State,
    body: Option<&Value>,
    rules: &Rules,
    _now: &str,
) -> Result<(), &'static str> {
    let Some(id) = opt_field(body, "id").and_then(Value::as_str) else {
        return Err("memory not found");
    };
    let Some(index) = state.memories.iter().position(|memory| memory.id == id) else {
        return Err("memory not found");
    };
    let current = state.memories[index].clone();
    let content = match opt_field(body, "content") {
        None => current.content.clone(),
        Some(_) => {
            let value = normalize_trimmed(opt_field(body, "content"), rules.limits.max_content_chars);
            if value.is_empty() {
                return Err("memory content is required");
            }
            value
        }
    };
    let title = match opt_field(body, "title") {
        None => current.title.clone(),
        Some(_) => {
            let value = normalize_trimmed(opt_field(body, "title"), rules.limits.max_title_chars);
            if value.is_empty() {
                js_slice(first_line(&content), rules.limits.title_fallback_chars)
            } else {
                value
            }
        }
    };
    let kind = match opt_field(body, "kind") {
        None => current.kind.clone(),
        Some(value) => match value.as_str() {
            Some(text) if rules.memory_kinds.iter().any(|kind| kind == text) => text.to_string(),
            _ => return Err("unknown memory kind"),
        },
    };
    let emotion = match opt_field(body, "emotion") {
        None => current.emotion.clone(),
        Some(value) => match value.as_str() {
            Some(text) if rules.moods.contains_key(text) => text.to_string(),
            _ => return Err("unknown mood"),
        },
    };
    let tags = match opt_field(body, "tags") {
        None => current.tags.clone(),
        Some(_) => normalize_tags(opt_field(body, "tags"), rules),
    };
    let importance = match opt_field(body, "importance") {
        None => current.importance,
        Some(value) => clamp(
            Some(value),
            rules.limits.importance_min,
            rules.limits.importance_max,
            current.importance as f64,
        )
        .round() as i64,
    };
    let memory = &mut state.memories[index];
    memory.title = title;
    memory.content = content;
    memory.kind = kind;
    memory.tags = tags;
    memory.importance = importance;
    memory.emotion = emotion;
    Ok(())
}

fn parse_iso_seconds(text: &str) -> Option<i64> {
    let value = text.trim();
    if value.len() < 19 {
        return None;
    }
    let year: i64 = value.get(0..4)?.parse().ok()?;
    let month: i64 = value.get(5..7)?.parse().ok()?;
    let day: i64 = value.get(8..10)?.parse().ok()?;
    let hour: i64 = value.get(11..13)?.parse().ok()?;
    let minute: i64 = value.get(14..16)?.parse().ok()?;
    let second: i64 = value.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Days from civil (Gregorian calendar, 1970-01-01 = 0). Timestamps written
    // by the Host are UTC (`toISOString()`), so no timezone conversion is needed.
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + hour * 3600 + minute * 60 + second)
}

fn memory_recency(memory: &Memory, now_seconds: Option<i64>, rules: &Rules) -> f64 {
    let reference = memory
        .last_recalled_at
        .as_deref()
        .filter(|value| !value.is_empty())
        .unwrap_or(&memory.created_at);
    let Some(then_seconds) = parse_iso_seconds(reference) else {
        return 0.5;
    };
    let Some(now_seconds) = now_seconds else {
        return 0.5;
    };
    let age_days = ((now_seconds - then_seconds) as f64 / 86400.0).max(0.0);
    let half_life = rules.retrieval.recency_half_life_days.max(0.1);
    0.5_f64.powf(age_days / half_life)
}

/// Split a natural-language query into searchable terms. Punctuation and
/// question words are removed, while time/attitude boundary words (最近、现在、
/// 以前、喜欢、下午…) become their own terms so "old vs new" questions keep
/// their meaning. Without whitespace, Chinese questions used to arrive as one
/// long term that could never match a memory.
fn split_query_terms(query: &str, rules: &Rules) -> Vec<(String, bool)> {
    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();
    for ch in query.chars() {
        if ch.is_alphanumeric() {
            current.push(ch);
        } else if !current.is_empty() {
            chunks.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    let mut drops: Vec<&str> = rules.retrieval.query_stopwords.iter().map(String::as_str).collect();
    drops.sort_by_key(|word| std::cmp::Reverse(word.chars().count()));
    let mut boundaries: Vec<&str> = rules.retrieval.query_boundaries.iter().map(String::as_str).collect();
    boundaries.sort_by_key(|word| std::cmp::Reverse(word.chars().count()));
    let generic: Vec<&str> = rules.retrieval.query_generic_words.iter().map(String::as_str).collect();
    let mut isolators: Vec<&str> = boundaries.iter().copied().chain(generic.iter().copied()).collect();
    isolators.sort_by_key(|word| std::cmp::Reverse(word.chars().count()));
    let mut terms: Vec<(String, bool)> = Vec::new();
    for chunk in chunks {
        let mut text = chunk;
        for word in &isolators {
            if !word.is_empty() && text.contains(word) {
                text = text.replace(word, &format!(" {} ", word));
            }
        }
        for word in &drops {
            if word.is_empty() || !text.contains(word) {
                continue;
            }
            // Leave two-character words alone when dropping a single-character
            // particle would damage them (e.g. 目的 / 和平).
            if word.chars().count() <= 1 && text.chars().filter(|ch| !ch.is_whitespace()).count() <= 2 {
                continue;
            }
            text = text.replace(word, " ");
        }
        for part in text.split_whitespace() {
            if part.is_empty() || terms.iter().any(|(known, _)| known == part) {
                continue;
            }
            terms.push((part.to_string(), generic.iter().any(|word| *word == part)));
            if terms.len() >= 32 {
                return terms;
            }
        }
    }
    terms
}

fn term_bigrams(term: &str) -> Vec<(char, char)> {
    let chars: Vec<char> = term.chars().collect();
    let mut pairs = Vec::new();
    if chars.len() < 2 {
        return pairs;
    }
    for window in chars.windows(2) {
        let pair = (window[0], window[1]);
        if !pair.0.is_whitespace() && !pair.1.is_whitespace() && !pairs.contains(&pair) {
            pairs.push(pair);
        }
    }
    pairs
}

fn bigram_coverage(pairs: &[(char, char)], field: &str) -> f64 {
    if pairs.is_empty() {
        return 0.0;
    }
    let chars: Vec<char> = field.chars().collect();
    if chars.len() < 2 {
        return 0.0;
    }
    let mut hit = 0usize;
    for pair in pairs {
        if chars.windows(2).any(|window| window[0] == pair.0 && window[1] == pair.1) {
            hit += 1;
        }
    }
    hit as f64 / pairs.len() as f64
}

/// Rank memories by term coverage/relevance, importance, recall reinforcement
/// and recency decay. Inspired by Generative Agents (importance/relevance/recency)
/// and MemoryBank (reinforcement/forgetting): terms are matched individually so
/// evidence spread across memories can still be recalled; newer memories win
/// conflicts when relevance/importance are close.
/// Return the per-field relevance contribution of one query term for one
/// memory: (title, tags, content). Exact substring matches get the full field
/// weight; long fragments with no exact hit fall back to character-bigram
/// coverage (e.g. 主人下午爱喝 vs 主人下午喜欢喝).
fn term_field_weights(
    term: &str,
    title_lower: &str,
    tags_joined: &str,
    content_lower: &str,
    weights: &RetrievalRules,
) -> (f64, f64, f64) {
    let in_title = title_lower.contains(term);
    let in_tags = tags_joined.contains(term);
    let in_content = content_lower.contains(term);
    if in_title || in_tags || in_content {
        return (
            if in_title { weights.field_weights.title } else { 0.0 },
            if in_tags { weights.field_weights.tags } else { 0.0 },
            if in_content { weights.field_weights.content } else { 0.0 },
        );
    }
    if term.chars().count() < 3 {
        return (0.0, 0.0, 0.0);
    }
    let pairs = term_bigrams(term);
    if pairs.len() < 2 {
        return (0.0, 0.0, 0.0);
    }
    let threshold = weights.fuzzy_coverage_threshold.clamp(0.1, 1.0);
    let title_cov = bigram_coverage(&pairs, title_lower);
    let tags_cov = bigram_coverage(&pairs, tags_joined);
    let content_cov = bigram_coverage(&pairs, content_lower);
    if title_cov.max(tags_cov).max(content_cov) < threshold {
        return (0.0, 0.0, 0.0);
    }
    (
        if title_cov >= threshold { weights.field_weights.title * title_cov } else { 0.0 },
        if tags_cov >= threshold { weights.field_weights.tags * tags_cov } else { 0.0 },
        if content_cov >= threshold { weights.field_weights.content * content_cov } else { 0.0 },
    )
}

fn rank_memories(
    state: &State,
    body: Option<&Value>,
    rules: &Rules,
    now: &str,
) -> (Vec<(usize, f64)>, usize) {
    let query = normalize_trimmed(opt_field(body, "query"), 500).to_lowercase();
    let terms = split_query_terms(&query, rules);
    let kind_filter = opt_field(body, "kind")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let tag_filter = opt_field(body, "tag")
        .and_then(Value::as_str)
        .map(|value| value.trim().to_lowercase())
        .filter(|value| !value.is_empty());
    let limit_number = js_to_number(opt_field(body, "limit"));
    let limit = if limit_number.is_finite() && limit_number >= 1.0 {
        limit_number.floor().min(50.0) as usize
    } else {
        rules.summary.max_memories.max(1)
    };
    let now_seconds = parse_iso_seconds(now);
    let weights = &rules.retrieval;

    // Pass 1: match terms per candidate memory and count document frequency so
    // very common words (主人, 喜欢) do not drown out rare, specific ones.
    let mut candidates: Vec<(usize, Vec<(f64, f64, f64)>)> = Vec::new();
    let mut document_frequency: Vec<usize> = vec![0; terms.len()];
    let has_specific_terms = terms.iter().any(|(_, generic)| !*generic);
    for (index, memory) in state.memories.iter().enumerate() {
        if !kind_filter.is_empty() && !memory.kind.eq_ignore_ascii_case(kind_filter) {
            continue;
        }
        if let Some(tag) = &tag_filter {
            if !memory.tags.iter().any(|item| item.to_lowercase() == *tag) {
                continue;
            }
        }
        let title_lower = memory.title.to_lowercase();
        let content_lower = memory.content.to_lowercase();
        let tags_lower: Vec<String> = memory.tags.iter().map(|tag| tag.to_lowercase()).collect();
        let tags_joined = tags_lower.join(" ");
        let mut matches: Vec<(f64, f64, f64)> = Vec::with_capacity(terms.len());
        let mut matched_terms = 0usize;
        let mut matched_specific = 0usize;
        for (term_index, (term, generic)) in terms.iter().enumerate() {
            let (title_score, tags_score, content_score) =
                term_field_weights(term, &title_lower, &tags_joined, &content_lower, weights);
            if title_score > 0.0 || tags_score > 0.0 || content_score > 0.0 {
                matched_terms += 1;
                if !*generic {
                    matched_specific += 1;
                }
                document_frequency[term_index] += 1;
            }
            matches.push((title_score, tags_score, content_score));
        }
        if !terms.is_empty() {
            // Generic attitude words (喜欢/觉得) may add relevance, but when a
            // query also has specific terms they cannot satisfy it on their own.
            let satisfied = if has_specific_terms { matched_specific > 0 } else { matched_terms > 0 };
            if !satisfied {
                continue;
            }
        }
        candidates.push((index, matches));
    }

    // BM25-style inverse document frequency: terms present in almost every
    // memory (主人) approach zero while rare, distinguishing terms (下午, 生日)
    // get high weight.
    let total_memories = state.memories.len().max(1) as f64;
    let idf: Vec<f64> = document_frequency
        .iter()
        .map(|&df| {
            (((total_memories - df as f64 + 0.5) / (df as f64 + 0.5) + 1.0).ln()).max(0.0)
        })
        .collect();

    let mut hits: Vec<(usize, f64)> = Vec::new();
    for (index, matches) in candidates {
        let memory = &state.memories[index];
        let mut term_score = 0.0;
        let mut matched_terms = 0usize;
        for (term_index, (title_score, tags_score, content_score)) in matches.iter().enumerate() {
            if *title_score > 0.0 || *tags_score > 0.0 || *content_score > 0.0 {
                matched_terms += 1;
                term_score += (title_score + tags_score + content_score) * idf[term_index];
            }
        }
        let recency = memory_recency(memory, now_seconds, rules);
        let importance_norm = (memory.importance as f64 / 5.0).clamp(0.0, 1.0);
        let recall_boost = (1.0 + memory.recall_count.max(0) as f64).ln();
        let coverage = if terms.is_empty() {
            1.0
        } else {
            matched_terms as f64 / terms.len() as f64
        };
        let score = term_score
            + weights.coverage_weight * coverage
            + weights.importance_weight * importance_norm
            + weights.recall_weight * recall_boost
            + weights.recency_weight * recency;
        hits.push((index, score));
    }
    let total = hits.len();
    hits.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| state.memories[b.0].created_at.cmp(&state.memories[a.0].created_at))
    });
    hits.truncate(limit);
    (hits, total)
}

fn search_hits<'a>(
    state: &'a State,
    ranked: &[(usize, f64)],
) -> Vec<MemoryHit<'a>> {
    ranked
        .iter()
        .filter_map(|(index, score)| {
            state.memories.get(*index).map(|memory| MemoryHit {
                memory,
                score: *score,
            })
        })
        .collect()
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn build_state_summary(state: &State, rules: &Rules, now: &str) -> String {
    let summary = &rules.summary;
    let mut out = String::new();
    out.push_str(&summary.heading);
    out.push_str("\n\n");
    let current = &state.emotion.current;
    if current.updated_at.is_some()
        || current.id != rules.default_mood
        || (current.energy - rules.limits.default_energy).abs() > 0.000001
    {
        out.push_str(&format!(
            "- 当前情绪：{}（愉悦度 {:.2} / 激活度 {:.2} / 精力 {:.2}）",
            current.id, current.valence, current.arousal, current.energy
        ));
        if let Some(at) = &current.updated_at {
            if !at.is_empty() {
                out.push_str(&format!("，记录于 {at}"));
            }
        }
        out.push('\n');
    } else {
        out.push_str("- 当前情绪：还没有记录，保持平静的初始状态。\n");
    }
    if !state.emotion.history.is_empty() {
        let skip = state.emotion.history.len().saturating_sub(3);
        let trend: Vec<&str> = state
            .emotion
            .history
            .iter()
            .skip(skip)
            .map(|event| event.id.as_str())
            .collect();
        out.push_str(&format!("- 最近情绪记录（旧→新）：{}\n", trend.join(" → ")));
    }
    let stage_label = match state.personality.stage.as_str() {
        "grown" => "已成长",
        "forming" => "形成中",
        _ => "种子期（尚未形成）",
    };
    out.push_str(&format!("- 性格阶段：{stage_label}"));
    if !state.personality.summary.trim().is_empty() {
        out.push_str(&format!("；自我总结：{}", one_line(&state.personality.summary)));
    }
    out.push('\n');
    let formed: Vec<&Trait> = state
        .personality
        .traits
        .iter()
        .filter(|trait_item| trait_item.confidence >= summary.min_trait_confidence)
        .collect();
    if formed.is_empty() {
        out.push_str("- 性格倾向：还没有形成稳定倾向（保持初始状态）。\n");
    } else {
        let parts: Vec<String> = formed
            .iter()
            .map(|trait_item| {
                format!(
                    "{} {:.0}%（置信度 {:.0}%）",
                    trait_item.id,
                    trait_item.value * 100.0,
                    trait_item.confidence * 100.0
                )
            })
            .collect();
        out.push_str(&format!("- 性格倾向：{}\n", parts.join("、")));
    }
    if !state.personality.history.is_empty() {
        let skip = state
            .personality
            .history
            .len()
            .saturating_sub(summary.max_growth_history);
        let notes: Vec<String> = state
            .personality
            .history
            .iter()
            .skip(skip)
            .filter_map(|item| {
                let text = obj_field(item, "title")
                    .and_then(Value::as_str)
                    .or_else(|| obj_field(item, "note").and_then(Value::as_str))
                    .map(one_line)
                    .filter(|text| !text.is_empty())?;
                let mut result = js_slice(&text, 100);
                if let Some(Value::Array(ids)) = obj_field(item, "sourceMemoryIds") {
                    if !ids.is_empty() {
                        result.push_str(&format!("（基于 {} 条记忆）", ids.len()));
                    }
                }
                Some(result)
            })
            .collect();
        if !notes.is_empty() {
            out.push_str(&format!("- 最近成长：{}\n", notes.join("；")));
        }
    }
    out.push_str(&format!("\n- 记忆总数：{}\n", state.memories.len()));
    if state.memories.is_empty() {
        out.push_str("  - 还没有记忆。\n");
    } else {
        let (ranked, _) = rank_memories(state, None, rules, now);
        for (index, _) in ranked {
            let Some(memory) = state.memories.get(index) else {
                continue;
            };
            let title = js_slice(&one_line(&memory.title), summary.memory_title_chars);
            let content = js_slice(&one_line(&memory.content), summary.memory_content_chars);
            let tags = if memory.tags.is_empty() {
                String::new()
            } else {
                format!("，标签：{}", memory.tags.join("、"))
            };
            out.push_str(&format!(
                "  - [{}] {}（重要度 {}/5{}）：{}\n",
                memory.kind, title, memory.importance, tags, content
            ));
        }
    }
    out.push('\n');
    out.push_str(&summary.identity_note);
    out.push('\n');
    out.push_str(&summary.relationship_guide);
    out.push('\n');
    out.push_str(&summary.tools_guide);
    out
}

/* ----------------------------------------------------- resident state slot */

thread_local! {
    static STATE_CELL: RefCell<Option<State>> = const { RefCell::new(None) };
}

fn with_state<R>(rules: &Rules, f: impl FnOnce(&mut State) -> R) -> R {
    STATE_CELL.with(|cell| {
        let mut guard = cell.borrow_mut();
        let state = guard.get_or_insert_with(|| default_state(rules));
        f(state)
    })
}

fn handle_request(request: &Value, rules: &Rules) -> Vec<u8> {
    let op = obj_field(request, "op")
        .and_then(Value::as_str)
        .unwrap_or("");
    let now = obj_field(request, "now")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_NOW);
    let state_value = obj_field(request, "state");
    let body = obj_field(request, "body");
    let new_id = obj_field(request, "newId").and_then(Value::as_str);

    match op {
        "rules" => to_bytes(&RulesResponse {
            ok: true,
            rules,
            engine: engine_info(rules),
        }),
        "engine_info" => to_bytes(&EngineResponse {
            ok: true,
            engine: engine_info(rules),
        }),
        "normalize_state" | "get_state" => {
            let state = normalize_state(state_value, rules, now);
            ok_state(&state)
        }
        "update_settings" => {
            let mut state = normalize_state(state_value, rules, now);
            if apply_update_settings(&mut state, body, rules) {
                ok_state(&state)
            } else {
                error_response(400, "no valid setting fields")
            }
        }
        "checkin_emotion" => {
            let mut state = normalize_state(state_value, rules, now);
            match apply_checkin_emotion(&mut state, body, rules, now) {
                Ok(()) => ok_state(&state),
                Err(message) => error_response(400, message),
            }
        }
        "create_memory" => {
            let mut state = normalize_state(state_value, rules, now);
            match apply_create_memory(&mut state, body, rules, now, new_id) {
                Ok(id) => ok_state_created(&state, &id),
                Err(message) => error_response(400, message),
            }
        }
        "recall_memory" => {
            let mut state = normalize_state(state_value, rules, now);
            match apply_recall_memory(&mut state, body, now) {
                Ok(()) => ok_state(&state),
                Err(message) => error_response(404, message),
            }
        }
        "delete_memory" => {
            let mut state = normalize_state(state_value, rules, now);
            match apply_delete_memory(&mut state, body) {
                Ok(()) => ok_state(&state),
                Err(message) => error_response(404, message),
            }
        }
        "state_load" => {
            let state = normalize_state(state_value, rules, now);
            let bytes = ok_state(&state);
            STATE_CELL.with(|cell| {
                *cell.borrow_mut() = Some(state);
            });
            bytes
        }
        "state_get" => with_state(rules, |state| ok_state(state)),
        "state_update_settings" => with_state(rules, |state| {
            if apply_update_settings(state, body, rules) {
                ok_state(state)
            } else {
                error_response(400, "no valid setting fields")
            }
        }),
        "state_checkin_emotion" => with_state(rules, |state| {
            match apply_checkin_emotion(state, body, rules, now) {
                Ok(()) => ok_state(state),
                Err(message) => error_response(400, message),
            }
        }),
        "state_create_memory" => with_state(rules, |state| {
            match apply_create_memory(state, body, rules, now, new_id) {
                Ok(id) => ok_state_created(state, &id),
                Err(message) => error_response(400, message),
            }
        }),
        "state_recall_memory" => with_state(rules, |state| {
            match apply_recall_memory(state, body, now) {
                Ok(()) => ok_state(state),
                Err(message) => error_response(404, message),
            }
        }),
        "state_delete_memory" => with_state(rules, |state| match apply_delete_memory(state, body) {
            Ok(()) => ok_state(state),
            Err(message) => error_response(404, message),
        }),
        "state_search_memories" => with_state(rules, |state| {
            let (ranked, total) = rank_memories(state, body, rules, now);
            let memories = search_hits(state, &ranked);
            to_bytes(&MemorySearchResponse {
                ok: true,
                memories,
                total,
            })
        }),
        "state_recall_memories" => with_state(rules, |state| {
            let (ranked, total) = rank_memories(state, body, rules, now);
            for (index, _) in &ranked {
                if let Some(memory) = state.memories.get_mut(*index) {
                    memory.recall_count = memory.recall_count.saturating_add(1);
                    memory.last_recalled_at = Some(now.to_string());
                }
            }
            let memories = search_hits(state, &ranked);
            to_bytes(&MemorySearchResponse {
                ok: true,
                memories,
                total,
            })
        }),
        "state_update_memory" => with_state(rules, |state| {
            match apply_update_memory(state, body, rules, now) {
                Ok(()) => ok_state(state),
                Err(message) if message == "memory not found" => error_response(404, message),
                Err(message) => error_response(400, message),
            }
        }),
        "state_record_growth" => with_state(rules, |state| {
            match apply_record_growth(state, body, rules, now) {
                Ok(()) => ok_state(state),
                Err(message) => error_response(400, message),
            }
        }),
        "context_summary" => {
            let state = normalize_state(state_value, rules, now);
            let text = build_state_summary(&state, rules, now);
            to_bytes(&TextResponse { ok: true, text })
        }
        "persona_seed_plan" => {
            let living = js_nullish_string(obj_field(request, "living"));
            let seed = js_nullish_string(obj_field(request, "seed"));
            let action = if !normalize_persona(&living).is_empty() {
                "keep"
            } else if normalize_persona(&seed).is_empty() {
                "fallback"
            } else {
                "copy_seed"
            };
            to_bytes(&ActionResponse { ok: true, action })
        }
        "persona_source" => {
            let living = js_nullish_string(obj_field(request, "living"));
            let source = if normalize_persona(&living).is_empty() {
                "bundled"
            } else {
                "living"
            };
            to_bytes(&SourceResponse { ok: true, source })
        }
        "persona_info" => {
            let living = normalize_persona(&js_nullish_string(obj_field(request, "living")));
            let seed = normalize_persona(&js_nullish_string(obj_field(request, "seed")));
            let source = if living.is_empty() { "bundled" } else { "living" };
            let text = if living.is_empty() { seed } else { living };
            to_bytes(&PersonaInfoResponse {
                ok: true,
                persona_source: source,
                persona_text: text,
            })
        }
        "persona_context" => {
            if matches!(obj_field(request, "inject"), Some(Value::Bool(false))) {
                return to_bytes(&TextResponse {
                    ok: true,
                    text: String::new(),
                });
            }
            let living = normalize_persona(&js_nullish_string(obj_field(request, "living")));
            let seed = normalize_persona(&js_nullish_string(obj_field(request, "seed")));
            let body_text = if living.is_empty() { seed } else { living };
            if body_text.is_empty() {
                return error_response(500, &rules.persona.error);
            }
            let text = format!(
                "{}\n{}\n\n{}\n\n{}",
                rules.persona.heading, rules.persona.intro, body_text, rules.persona.constraint
            );
            to_bytes(&TextResponse { ok: true, text })
        }
        _ => error_response(400, "unknown op"),
    }
}

fn encode_response(input: &[u8]) -> Vec<u8> {
    match serde_json::from_slice::<Value>(input) {
        Ok(request) => match rules() {
            Ok(rules) => handle_request(&request, rules),
            Err(error) => error_response(500, &error),
        },
        Err(_) => error_response(400, "invalid request json"),
    }
}

fn leak_output(payload: Vec<u8>) -> *mut u8 {
    let mut out = Vec::with_capacity(4 + payload.len());
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(&payload);
    let mut boxed = out.into_boxed_slice();
    let pointer = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    pointer
}

/* -------------------------------------------------------- WASM ABI exports */

/// Allocate `len` zeroed bytes for a request written by the JS host.
#[no_mangle]
pub extern "C" fn sf_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let mut boxed = vec![0u8; len].into_boxed_slice();
    let pointer = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    pointer
}

/// Free a buffer previously returned by `sf_alloc` or `sf_call`.
#[no_mangle]
pub extern "C" fn sf_free(pointer: *mut u8, len: usize) {
    if pointer.is_null() || len == 0 {
        return;
    }
    unsafe {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, len)));
    }
}

/// Handle one JSON request. Returns a buffer: u32 LE payload length + UTF-8 JSON.
#[no_mangle]
pub extern "C" fn sf_call(pointer: *const u8, len: usize) -> *mut u8 {
    let input = if pointer.is_null() || len == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(pointer, len) }
    };
    leak_output(encode_response(input))
}
