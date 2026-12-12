'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

/** Listanäkymään riittävä osa kampanjasta. */
function listRow(c) {
  return {
    id: c.id,
    url: c.url,
    title: c.title || '',
    theme: c.theme || '',
    goal: c.goal || '',
    status: c.status,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    brand: c.brand || '',
    brandKey: c.brandKey || '',
    siteName: (c.profile && c.profile.siteName) || '',
    // Mainostajan nimi kampanjarungosta (esim. "Happy Angler"), jotta listat eivät näytä pelkkää osoitetta.
    brandName: c.brand || (c.strategy && c.strategy.brandName) || (c.draftOf && c.draftOf.brandName) || '',
    kind: c.kind || null,
    ...(c.draftOf ? { draftOf: { id: c.draftOf.id, title: c.draftOf.title } } : {}),
    channels: Array.isArray(c.channels) ? c.channels : [],
    schedule: c.schedule || null,
    archived: Boolean(c.archived),
    archivedAt: c.archivedAt || null,
    reason: stopReason(c),
    hasVideos: hasVideos(c),
  };
}

/** Säilytettävät videot: vanhoja videoita ei poisteta (käyttäjä 5.12.). */
function hasVideos(c) {
  return Boolean(c.videos && !c.videos.pruned && Array.isArray(c.videos.items) && c.videos.items.length);
}

/** Syy, miksi kampanja jäi kesken (epäonnistunut tai pysäytetty), muuten null. */
function stopReason(c) {
  if (c.status !== 'failed' && c.status !== 'stopped') return null;
  if (c.error) return String(c.error);
  const step = Object.values(c.steps || {}).find((s) => s && s.status === 'failed');
  if (step) return `${step.label || 'Vaihe'} epäonnistui${step.note ? `: ${step.note}` : '.'}`;
  return c.status === 'stopped' ? 'Kampanja pysäytettiin.' : 'Kampanjan luonti epäonnistui.';
}

const INTERRUPTED = 'Palvelin käynnistyi uudelleen kesken kampanjan luonnin. Luo kampanja uudelleen.';

function markInterrupted(c) {
  if (c.status !== 'running') return null;
  const steps = { ...c.steps };
  for (const [k, s] of Object.entries(steps)) if (s.status === 'running' || s.status === 'pending') steps[k] = { ...s, status: 'failed' };
  return { ...c, status: 'failed', error: INTERRUPTED, steps, updatedAt: new Date().toISOString() };
}

/** Tiedostopohjainen arkisto: kehitykseen ja testeihin. Renderin ilmaisessa palvelussa tiedostot katoavat. */
class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.kind = 'file';
  }

  file(id) {
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
    return path.join(this.dir, 'campaigns', id + '.json');
  }

  async init() {
    await fs.mkdir(path.join(this.dir, 'campaigns'), { recursive: true });
    await fs.mkdir(path.join(this.dir, 'assets'), { recursive: true });
    for (const c of await this.all()) {
      const fixed = markInterrupted(c);
      if (fixed) await this.save(fixed);
    }
  }

  async all() {
    const names = await fs.readdir(path.join(this.dir, 'campaigns'));
    const out = [];
    for (const n of names) {
      if (!n.endsWith('.json')) continue;
      try {
        out.push(JSON.parse(await fs.readFile(path.join(this.dir, 'campaigns', n), 'utf8')));
      } catch {
        // Keskeneräinen tiedosto ohitetaan.
      }
    }
    return out;
  }

  async save(c) {
    const f = this.file(c.id);
    const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(c));
    await fs.rename(tmp, f);
    return c;
  }

  async get(id) {
    const f = this.file(id);
    if (!f) return null;
    try {
      return JSON.parse(await fs.readFile(f, 'utf8'));
    } catch {
      return null;
    }
  }

  async list(limit = 100) {
    const all = await this.all();
    all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return all.slice(0, limit).map(listRow);
  }

  assetPath(id, name) {
    if (!this.file(id) || !/^[a-z0-9._-]{1,80}$/.test(name)) return null;
    return path.join(this.dir, 'assets', id, name);
  }

  async putAsset(id, name, contentType, data) {
    const p = this.assetPath(id, name);
    if (!p) throw new Error('Virheellinen tiedostonimi: ' + name);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data);
    await fs.writeFile(p + '.type', contentType);
  }

  async getAsset(id, name) {
    const p = this.assetPath(id, name);
    if (!p) return null;
    try {
      return { data: await fs.readFile(p), contentType: await fs.readFile(p + '.type', 'utf8') };
    } catch {
      return null;
    }
  }
  /** Palvelimen asetukset (esim. Google Drive -yhteys). */
  async getSetting(key) {
    try {
      return JSON.parse(await fs.readFile(path.join(this.dir, 'settings.json'), 'utf8'))[key] ?? null;
    } catch {
      return null;
    }
  }

  async setSetting(key, value) {
    const f = path.join(this.dir, 'settings.json');
    let all = {};
    try {
      all = JSON.parse(await fs.readFile(f, 'utf8'));
    } catch {
      // ei vielä asetuksia
    }
    if (value === null) delete all[key];
    else all[key] = value;
    await fs.writeFile(f, JSON.stringify(all), { mode: 0o600 });
  }

  /** Poistaa kampanjan ja sen tiedostot arkistosta. */
  async remove(id) {
    const f = this.file(id);
    if (!f) return;
    await fs.rm(f, { force: true });
    await fs.rm(path.join(this.dir, 'assets', id), { recursive: true, force: true });
  }

  async deleteAsset(id, name) {
    const p = this.assetPath(id, name);
    if (!p) return;
    await fs.rm(p, { force: true });
    await fs.rm(p + '.type', { force: true });
  }
}

/** PostgreSQL-arkisto (esim. ilmainen Neon). Taulut luodaan automaattisesti. */
class PgStore {
  constructor(pool) {
    this.pool = pool;
    this.kind = 'postgres';
  }

  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        data JSONB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS campaigns_created ON campaigns (created_at DESC);
      CREATE TABLE IF NOT EXISTS campaign_assets (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        PRIMARY KEY (campaign_id, name)
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL
      );
    `);
    const { rows } = await this.pool.query("SELECT data FROM campaigns WHERE status = 'running'");
    for (const r of rows) {
      const fixed = markInterrupted(r.data);
      if (fixed) await this.save(fixed);
    }
  }

  async save(c) {
    await this.pool.query(
      `INSERT INTO campaigns (id, url, status, created_at, updated_at, data) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET status = $3, updated_at = $5, data = $6`,
      [c.id, c.url, c.status, c.createdAt, c.updatedAt, c]
    );
    return c;
  }

  async get(id) {
    const { rows } = await this.pool.query('SELECT data FROM campaigns WHERE id = $1', [id]);
    return rows[0] ? rows[0].data : null;
  }

  async list(limit = 100) {
    const { rows } = await this.pool.query('SELECT data FROM campaigns ORDER BY created_at DESC LIMIT $1', [limit]);
    return rows.map((r) => listRow(r.data));
  }

  async putAsset(id, name, contentType, data) {
    await this.pool.query(
      `INSERT INTO campaign_assets (campaign_id, name, content_type, data) VALUES ($1,$2,$3,$4)
       ON CONFLICT (campaign_id, name) DO UPDATE SET content_type = $3, data = $4`,
      [id, name, contentType, data]
    );
  }

  async getAsset(id, name) {
    const { rows } = await this.pool.query(
      'SELECT content_type, data FROM campaign_assets WHERE campaign_id = $1 AND name = $2',
      [id, name]
    );
    return rows[0] ? { contentType: rows[0].content_type, data: rows[0].data } : null;
  }
  async getSetting(key) {
    const { rows } = await this.pool.query('SELECT value FROM settings WHERE key = $1', [key]);
    return rows[0] ? rows[0].value : null;
  }

  async setSetting(key, value) {
    if (value === null) await this.pool.query('DELETE FROM settings WHERE key = $1', [key]);
    else await this.pool.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, JSON.stringify(value)]);
  }

  /** Poistaa kampanjan; tiedostot poistuvat ON DELETE CASCADE -säännöllä. */
  async remove(id) {
    await this.pool.query('DELETE FROM campaigns WHERE id = $1', [id]);
  }

  async deleteAsset(id, name) {
    await this.pool.query('DELETE FROM campaign_assets WHERE campaign_id = $1 AND name = $2', [id, name]);
  }
}

async function createStore(env = process.env) {
  let store;
  if (env.DATABASE_URL) {
    const { Pool } = require('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(env.DATABASE_URL);
    const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: local ? false : { rejectUnauthorized: false }, max: 4 });
    store = new PgStore(pool);
  } else {
    store = new FileStore(env.DATA_DIR || path.join(__dirname, '..', 'data'));
  }
  await store.init();
  return store;
}

module.exports = { createStore, FileStore, PgStore, listRow, hasVideos, stopReason };
