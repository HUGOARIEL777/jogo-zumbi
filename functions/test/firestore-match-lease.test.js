'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFirestoreMatchLease } = require('../src/firestore-match-lease');

function fakeFirestore() {
  const docs = new Map();
  return {
    collection(name) {
      assert.equal(name, 'partidas-autoritativas-leases');
      return { doc(id) { return { id }; } };
    },
    async runTransaction(work) {
      const writes = [];
      const tx = {
        async get(ref) {
          const data = docs.get(ref.id);
          return { exists: data !== undefined, data: () => structuredClone(data) };
        },
        set(ref, data) { writes.push(() => docs.set(ref.id, structuredClone(data))); },
        update(ref, patch) {
          writes.push(() => docs.set(ref.id, { ...docs.get(ref.id), ...structuredClone(patch) }));
        },
        delete(ref) { writes.push(() => docs.delete(ref.id)); }
      };
      const result = await work(tx);
      for (const write of writes) write();
      return result;
    }
  };
}

const matchId = 'match_authority_123456';
const ownerA = 'worker_authority_0001';
const ownerB = 'worker_authority_0002';

test('um worker adquire lease e outro não assume antes da expiração', async () => {
  let now = 10000;
  const lease = createFirestoreMatchLease({ firestore: fakeFirestore(), now: () => now, leaseMs: 5000 });
  const first = await lease.acquire(matchId, ownerA);
  assert.equal(first.acquired, true);
  assert.equal(first.fencingToken, 1);
  assert.deepEqual(await lease.acquire(matchId, ownerB), { acquired: false, expiresAt: 15000 });
});

test('lease expirada pode ser assumida com fencing token maior', async () => {
  let now = 10000;
  const lease = createFirestoreMatchLease({ firestore: fakeFirestore(), now: () => now, leaseMs: 5000 });
  const first = await lease.acquire(matchId, ownerA);
  now = 15001;
  const second = await lease.acquire(matchId, ownerB);
  assert.equal(second.acquired, true);
  assert.equal(second.fencingToken, first.fencingToken + 1);
});

test('renovação e liberação exigem proprietário e fencing token atuais', async () => {
  let now = 10000;
  const lease = createFirestoreMatchLease({ firestore: fakeFirestore(), now: () => now, leaseMs: 5000 });
  const acquired = await lease.acquire(matchId, ownerA);
  assert.equal((await lease.renew(matchId, ownerB, acquired.fencingToken)).renewed, false);
  assert.equal((await lease.renew(matchId, ownerA, acquired.fencingToken)).renewed, true);
  assert.equal((await lease.release(matchId, ownerB, acquired.fencingToken)).released, false);
  assert.equal((await lease.release(matchId, ownerA, acquired.fencingToken)).released, true);
});

test('valida IDs e configuração do lease', async () => {
  assert.throws(() => createFirestoreMatchLease({ firestore: fakeFirestore(), leaseMs: 10 }), /lease-duration-invalid/);
  const lease = createFirestoreMatchLease({ firestore: fakeFirestore() });
  await assert.rejects(lease.acquire('bad', ownerA), /match-id-invalid/);
  await assert.rejects(lease.acquire(matchId, 'bad'), /owner-id-invalid/);
});
