'use strict';

const crypto = require('node:crypto');

const MAX_CLOCK_SKEW_MS = 60_000;
const EVENT_ID_RE = /^[A-Za-z0-9_-]{16,80}$/;
const UID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MATCH_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

function canonicalPayload(body) {
  return [body.uid, body.matchId, body.eventId, String(body.timestamp), body.zombieType]
    .join('\n');
}

function signKillEvent(body, secret) {
  return crypto.createHmac('sha256', secret)
    .update(canonicalPayload(body), 'utf8')
    .digest('hex');
}

function safeEqualHex(actual, expected) {
  if (typeof actual !== 'string' || !/^[a-f0-9]{64}$/i.test(actual) ||
      typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected)) return false;
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function validateKillEvent(body, signature, secret, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'invalid-body' };
  }
  const keys = Object.keys(body).sort().join(',');
  if (keys !== 'eventId,matchId,timestamp,uid,zombieType') {
    return { ok: false, status: 400, error: 'unexpected-fields' };
  }
  if (typeof body.uid !== 'string' || !UID_RE.test(body.uid) ||
      typeof body.matchId !== 'string' || !MATCH_ID_RE.test(body.matchId) ||
      typeof body.eventId !== 'string' || !EVENT_ID_RE.test(body.eventId) ||
      !Number.isSafeInteger(body.timestamp) ||
      typeof body.zombieType !== 'string' ||
      !/^(walker|runner|brute|boss)$/.test(body.zombieType)) {
    return { ok: false, status: 400, error: 'invalid-event' };
  }
  if (!secret || typeof secret !== 'string' || secret.length < 32) {
    return { ok: false, status: 503, error: 'server-secret-not-configured' };
  }
  if (Math.abs(now - body.timestamp) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, status: 401, error: 'stale-event' };
  }
  const expected = signKillEvent(body, secret);
  if (!safeEqualHex(signature, expected)) {
    return { ok: false, status: 401, error: 'invalid-signature' };
  }
  return { ok: true, value: body };
}

function eventDocumentId(matchId, eventId) {
  // Hash da tupla evita colisões causadas por separadores presentes nos IDs.
  return crypto.createHash('sha256').update(`${matchId}\\n${eventId}`, 'utf8').digest('hex');
}

function fortalezaMonth(timestamp) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date(timestamp));
  const year = parts.find((p) => p.type === 'year').value;
  const month = parts.find((p) => p.type === 'month').value;
  return `${year}-${month}`;
}

function createKillEventHandler({
  db, secret, clock = Date.now,
  increment = (amount) => require('firebase-admin/firestore').FieldValue.increment(amount)
}) {
  if (!db) throw new TypeError('Firestore Admin é obrigatório');
  return async (req, res) => {
    if (req.method !== 'POST') {
      res.set('Allow', 'POST').status(405).json({ error: 'method-not-allowed' });
      return;
    }
    const body = req.body;
    const validation = validateKillEvent(body, req.get('x-game-signature'), secret, clock());
    if (!validation.ok) {
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    const event = validation.value;
    const month = fortalezaMonth(event.timestamp);
    const eventRef = db.collection('eventos-abates-verificados')
      .doc(eventDocumentId(event.matchId, event.eventId));
    const matchRef = db.collection('partidas-autoritativas').doc(event.matchId);
    const statRef = db.collection('estatisticas-mensais').doc(month)
      .collection('jogadores').doc(event.uid);

    try {
      const result = await db.runTransaction(async (tx) => {
        const matchSnapshot = await tx.get(matchRef);
        if (!matchSnapshot.exists) return { rejected: 'match-not-found' };
        const match = matchSnapshot.data();
        if (!match || match.status !== 'running' ||
            !Array.isArray(match.playerUids) || !match.playerUids.includes(event.uid)) {
          return { rejected: 'player-not-in-active-match' };
        }
        // O evento precisa pertencer ao intervalo real da partida. Sem startedAt,
        // a partida não é elegível para pontuação competitiva.
        const startedAt = match.startedAt && typeof match.startedAt.toMillis === 'function'
          ? match.startedAt.toMillis()
          : (match.startedAt instanceof Date ? match.startedAt.getTime() : NaN);
        if (!Number.isFinite(startedAt) || event.timestamp < startedAt ||
            event.timestamp > clock() + MAX_CLOCK_SKEW_MS) {
          return { rejected: 'event-outside-match-window' };
        }
        const prior = await tx.get(eventRef);
        if (prior.exists) return { duplicate: true };
        tx.create(eventRef, {
          uid: event.uid, matchId: event.matchId, eventId: event.eventId,
          zombieType: event.zombieType, month, acceptedAt: new Date(clock())
        });
        tx.set(statRef, {
          uid: event.uid,
          kills: increment(1),
          updatedAt: require('firebase-admin/firestore').FieldValue.serverTimestamp()
        }, { merge: true });
        return { duplicate: false };
      });
      if (result.rejected) {
        res.status(result.rejected === 'match-not-found' ? 404 : 403)
          .json({ error: result.rejected });
        return;
      }
      res.status(result.duplicate ? 200 : 201).json({
        accepted: true, duplicate: result.duplicate, month
      });
    } catch (error) {
      console.error('Falha ao gravar evento de abate', error);
      res.status(500).json({ error: 'internal-error' });
    }
  };
}

module.exports = {
  MAX_CLOCK_SKEW_MS, canonicalPayload, signKillEvent, safeEqualHex,
  validateKillEvent, eventDocumentId, fortalezaMonth, createKillEventHandler
};
