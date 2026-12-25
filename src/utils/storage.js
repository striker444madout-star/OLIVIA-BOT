'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../../config.json');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const WARNINGS_FILE = path.join(DATA_DIR, 'warnings.json');
const AUTOMOD_FILE = path.join(DATA_DIR, 'automod.json');

// In-memory caches keep reads fast while serialized atomic writes persist safely.
let warningsCache = null;
let automodCache = null;
const writeChains = new Map();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonSync(filePath, fallback) {
  ensureDataDir();
  if (!fs.existsSync(filePath)) {
    return fallback;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    // Preserve corrupted file instead of silently overwriting it with empty data.
    const backupPath = `${filePath}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(filePath, backupPath);
      console.error(`[Storage] Corrupted JSON at ${filePath}. Backup saved to ${backupPath}:`, err.message);
    } catch {
      console.error(`[Storage] Failed to parse ${filePath}:`, err.message);
    }
    return fallback;
  }
}

/**
 * Serializes writes per file and swaps via a temporary file so concurrent
 * slash commands can never leave partially written JSON on disk.
 */
function writeJsonAtomic(filePath, data) {
  const previous = writeChains.get(filePath) || Promise.resolve();

  const next = previous
    .catch(() => {})
    .then(async () => {
      ensureDataDir();
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify(data, null, 2);
      await fsp.writeFile(tmpPath, payload, 'utf8');

      try {
        await fsp.rename(tmpPath, filePath);
      } catch (err) {
        // Fallback for Windows transient rename locks.
        if (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EXDEV') {
          await fsp.writeFile(filePath, payload, 'utf8');
          await fsp.unlink(tmpPath).catch(() => {});
        } else {
          await fsp.unlink(tmpPath).catch(() => {});
          throw err;
        }
      }
    });

  writeChains.set(filePath, next);
  return next;
}

function loadWarnings() {
  if (!warningsCache) {
    const parsed = readJsonSync(WARNINGS_FILE, {});
    warningsCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }
  return warningsCache;
}

function loadAutomod() {
  if (!automodCache) {
    const parsed = readJsonSync(AUTOMOD_FILE, {});
    automodCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }
  return automodCache;
}

/**
 * Appends a warning record for a user within a guild and persists it to disk.
 */
async function addWarning(guildId, userId, { moderatorId, moderatorTag, reason }) {
  const store = loadWarnings();
  if (!store[guildId]) store[guildId] = {};
  if (!Array.isArray(store[guildId][userId])) store[guildId][userId] = [];

  const warning = {
    id: crypto.randomBytes(4).toString('hex').toUpperCase(),
    reason: String(reason || 'No reason provided').slice(0, 512),
    moderatorId,
    moderatorTag,
    timestamp: new Date().toISOString(),
  };

  store[guildId][userId].push(warning);
  await writeJsonAtomic(WARNINGS_FILE, store);

  return {
    warning,
    total: store[guildId][userId].length,
  };
}

/**
 * Returns all warnings recorded for a user in a guild (newest first copy).
 */
function getWarnings(guildId, userId) {
  const store = loadWarnings();
  const list = store[guildId]?.[userId];
  if (!Array.isArray(list)) return [];
  return [...list].reverse();
}

/**
 * Removes all warnings for a user in a guild (not exposed unless needed, kept for completeness).
 */
async function clearWarnings(guildId, userId) {
  const store = loadWarnings();
  const existing = store[guildId]?.[userId];
  const count = Array.isArray(existing) ? existing.length : 0;
  if (count === 0) return 0;

  delete store[guildId][userId];
  if (Object.keys(store[guildId]).length === 0) {
    delete store[guildId];
  }
  await writeJsonAtomic(WARNINGS_FILE, store);
  return count;
}

/**
 * Returns merged Auto-Mod settings for a guild (defaults from config.json + guild overrides).
 */
function getAutomodSettings(guildId) {
  const store = loadAutomod();
  const overrides = store[guildId] || {};
  return {
    ...config.automod,
    ...overrides,
    allowedInviteCodes: Array.isArray(overrides.allowedInviteCodes)
      ? overrides.allowedInviteCodes
      : config.automod.allowedInviteCodes,
  };
}

/**
 * Updates and persists Auto-Mod overrides for a specific guild.
 */
async function updateAutomodSettings(guildId, patch) {
  const store = loadAutomod();
  store[guildId] = {
    ...(store[guildId] || {}),
    ...patch,
  };
  await writeJsonAtomic(AUTOMOD_FILE, store);
  return getAutomodSettings(guildId);
}

module.exports = {
  addWarning,
  getWarnings,
  clearWarnings,
  getAutomodSettings,
  updateAutomodSettings,
  WARNINGS_FILE,
  AUTOMOD_FILE,
};
