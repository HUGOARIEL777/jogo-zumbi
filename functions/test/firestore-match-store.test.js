'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFirestoreMatchStore } = require('../src/firestore-match-store');

function fakeFirestore() {
  const docs = new Map();
  const firestore = {
    collection(name) {
      assert.ok(['partidas-autoritativas', 'partidas-autoritativas-leases'].includes(name));
      return {
        doc(id) { const key = `${name}:${id}`; return { id: key, get: async () => snapshot(docs.get(key)) }; },
        where(field, operator, values) {
          assert.equal(field, 'status');
          assert.equal(operator, 'in');
          return { get: async () => ({
            docs: [...docs.entries()]
              .filter(([key, data]) => key.startsWith(`${name}:`) && values.includes(data.status))
              .map(([key, data]) => ({ id: key.slice(name.length + 1), data: () => structuredClone(data) }))
          }) };
        }
      };
    },
    async runTransaction(work) {
      const writes = [];
      const tx = {
        async get(ref) { return snapshot(docs.get(ref.id)); },
        set(ref, data) { writes.push(() => docs.set(ref.id, structuredClone(data))); },
        create(ref, data) {
          if (docs.has(ref.id)) throw new Error('already-exists');
          writes.push(() => docs.set(ref.id, structuredClone(data)));
        },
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
  return firestore;
}

function snapshot(data) {
  return { exists: data !== undefined, data: () => structuredClone(data) };
}

const id = 'match_authority_123456';

test('cria e lê estado serializado com versão inicial', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore(), now: () => new Date(1000) });
  assert.deepEqual(await store.create(id, { players: ['player_12345678'], tick: 0 }), {
    matchId: id, version: 1, status: 'waiting'
  });
  const saved = await store.read(id);
  assert.equal(saved.version, 1);
  assert.equal(saved.state.tick, 0);
});

test('recusa criar sala duplicada e IDs malformados', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore() });
  await store.create(id, { tick: 0 });
  await assert.rejects(store.create(id, { tick: 1 }), /match-already-exists/);
  await assert.rejects(store.read('bad'), /match-id-inválido/);
});

test('mutação exige versão esperada e incrementa versão atomicamente', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore() });
  await store.create(id, { tick: 0 });
  const result = await store.mutate(id, 1, state => {
    state.tick += 1;
    return { status: 'running', value: 'advanced' };
  });
  assert.deepEqual(result, {
    matchId: id, version: 2, status: 'running', result: 'advanced'
  });
  assert.equal((await store.read(id)).state.tick, 1);
  await assert.rejects(store.mutate(id, 1, () => {}), /match-version-conflict/);
});

test('não grava estado inválido nem aceita status desconhecido', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore() });
  await store.create(id, { tick: 0 });
  await assert.rejects(store.mutate(id, 1, state => {
    state.self = state;
  }), /circular|Converting/i);
  await assert.rejects(store.mutate(id, 1, () => ({ status: 'admin' })), /match-status-invalid/);
  assert.equal((await store.read(id)).version, 1);
});

test('remove somente na versão esperada', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore() });
  await store.create(id, { tick: 0 });
  await assert.rejects(store.remove(id, 2), /match-version-conflict/);
  assert.deepEqual(await store.remove(id, 1), { removed: true });
  await assert.rejects(store.read(id), /match-not-found/);
});

test('mutação fenced exige lease atual, token vigente e validade temporal', async () => {
  let nowMs = 10000;
  const firestore = fakeFirestore();
  const store = createFirestoreMatchStore({ firestore, now: () => new Date(nowMs) });
  await store.create(id, { tick: 0 });
  const leaseRef = firestore.collection('partidas-autoritativas-leases').doc(id);
  await firestore.runTransaction(async tx => {
    tx.set(leaseRef, { ownerId: 'worker_authority_0001', fencingToken: 8, expiresAt: 15000 });
  });
  const saved = await store.mutateFenced(id, 1, 'worker_authority_0001', 8, state => {
    state.tick++;
    return { status: 'running' };
  });
  assert.equal(saved.version, 2);
  assert.equal(saved.fencingToken, 8);
  await assert.rejects(
    store.mutateFenced(id, 2, 'worker_authority_0001', 7, () => {}),
    /match-lease-lost/
  );
  await assert.rejects(
    store.mutateFenced(id, 2, 'worker_authority_0002', 9, () => {}),
    /match-lease-lost/
  );
  nowMs = 15000;
  await assert.rejects(
    store.mutateFenced(id, 2, 'worker_authority_0001', 8, () => {}),
    /match-lease-lost/
  );
  assert.equal((await store.read(id)).version, 2);
});


test('lista somente partidas waiting/running para recuperação no boot', async () => {
  const store = createFirestoreMatchStore({ firestore: fakeFirestore() });
  await store.create(id, { tick: 0 });
  await store.mutate(id, 1, state => ({ status: 'running' }));
  const completedId = 'match_completed_1234';
  await store.create(completedId, { tick: 9 });
  await store.mutate(completedId, 1, () => ({ status: 'completed' }));
  const active = await store.listRecoverable();
  assert.equal(active.length, 1);
  assert.equal(active[0].matchId, id);
  assert.equal(active[0].status, 'running');
  assert.equal(active[0].version, 2);
});
