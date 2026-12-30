'use strict';

/**
 * Distributed lease for one authoritative match worker.
 *
 * This is a coordination primitive, not a replacement for the match store:
 * every state mutation must still use the store's expected version. The
 * monotonically increasing fencing token lets downstream writes reject a
 * worker whose lease was superseded.
 */
const MATCH_ID_RE = /^[A-Za-z0-9_-]{16,80}$/;
const OWNER_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

function createFirestoreMatchLease({ firestore, now = () => Date.now(), leaseMs = 15000 } = {}) {
  if (!firestore || typeof firestore.collection !== 'function' ||
      typeof firestore.runTransaction !== 'function') {
    throw new TypeError('firestore Admin SDK é obrigatório');
  }
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 120000) {
    throw new TypeError('lease-duration-invalid');
  }

  const leases = firestore.collection('partidas-autoritativas-leases');

  function refFor(matchId) {
    if (typeof matchId !== 'string' || !MATCH_ID_RE.test(matchId)) {
      throw new TypeError('match-id-invalid');
    }
    return leases.doc(matchId);
  }

  function validOwner(ownerId) {
    return typeof ownerId === 'string' && OWNER_ID_RE.test(ownerId);
  }

  async function acquire(matchId, ownerId) {
    if (!validOwner(ownerId)) throw new TypeError('owner-id-invalid');
    const ref = refFor(matchId);
    return firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const current = snap.exists ? snap.data() : null;
      const timestamp = now();
      if (current && current.ownerId !== ownerId && current.expiresAt > timestamp) {
        return { acquired: false, expiresAt: current.expiresAt };
      }
      const fencingToken = (Number.isSafeInteger(current?.fencingToken)
        ? current.fencingToken : 0) + 1;
      const record = {
        ownerId,
        fencingToken,
        acquiredAt: timestamp,
        expiresAt: timestamp + leaseMs
      };
      tx.set(ref, record);
      return { acquired: true, ...record };
    });
  }

  async function renew(matchId, ownerId, fencingToken) {
    if (!validOwner(ownerId) || !Number.isSafeInteger(fencingToken) || fencingToken < 1) {
      throw new TypeError('lease-identity-invalid');
    }
    const ref = refFor(matchId);
    return firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { renewed: false };
      const current = snap.data();
      const timestamp = now();
      if (current.ownerId !== ownerId || current.fencingToken !== fencingToken ||
          current.expiresAt <= timestamp) return { renewed: false };
      const expiresAt = timestamp + leaseMs;
      tx.update(ref, { expiresAt });
      return { renewed: true, expiresAt, fencingToken };
    });
  }

  async function release(matchId, ownerId, fencingToken) {
    if (!validOwner(ownerId) || !Number.isSafeInteger(fencingToken) || fencingToken < 1) {
      throw new TypeError('lease-identity-invalid');
    }
    const ref = refFor(matchId);
    return firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { released: false };
      const current = snap.data();
      if (current.ownerId !== ownerId || current.fencingToken !== fencingToken) {
        return { released: false };
      }
      tx.delete(ref);
      return { released: true };
    });
  }

  return { acquire, renew, release };
}

module.exports = { createFirestoreMatchLease };
