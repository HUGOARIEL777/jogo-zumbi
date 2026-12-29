'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { monthKey, buildMonthlyAwards, TIME_ZONE } = require('../src/monthly-rewards');

test('usa o mês de Fortaleza, inclusive na virada UTC', () => {
  assert.equal(TIME_ZONE, 'America/Fortaleza');
  assert.equal(monthKey(new Date('2026-03-01T02:59:59.000Z')), '2026-02');
  assert.equal(monthKey(new Date('2026-03-01T03:00:00.000Z')), '2026-03');
});

test('aceita somente meses AAAA-MM válidos', () => {
  for (const month of ['2026-00', '2026-13', '26-03', '2026-3', '2026/03', 'abc']) {
    assert.throws(() => buildMonthlyAwards({
      month, source: 'authoritative', ranking: []
    }), /Mês inválido/);
  }
  assert.deepEqual(buildMonthlyAwards({
    month: '2026-03', source: 'authoritative', ranking: []
  }), []);
});

test('bloqueia premiação sem origem autoritativa', () => {
  assert.throws(() => buildMonthlyAwards({
    month: '2026-03',
    ranking: [{ uid: 'jogador-1', kills: 100 }]
  }), /não autoritativo/);
});

test('gera os prêmios corretos e IDs idempotentes por mês, UID e item', () => {
  const input = {
    month: '2026-03',
    source: 'authoritative',
    ranking: [
      { uid: 'uid-3', kills: 300 },
      { uid: 'uid-1', kills: 500 },
      { uid: 'uid-2', kills: 400 }
    ]
  };
  const first = buildMonthlyAwards(input);
  const second = buildMonthlyAwards(input);
  assert.deepEqual(first, second);
  assert.deepEqual(first.map((x) => [x.uid, x.position, x.code]), [
    ['uid-1', 1, 'icone-campeao-dourado'],
    ['uid-1', 1, 'skin-lendaria'],
    ['uid-1', 1, 'skin-arma-lendaria'],
    ['uid-2', 2, 'icone-segundo-prata'],
    ['uid-3', 3, 'icone-terceiro-bronze']
  ]);
  assert.equal(new Set(first.map((x) => x.id)).size, first.length);
});

test('desempata por UID e rejeita UID repetido ou kills inválidos', () => {
  const result = buildMonthlyAwards({
    month: '2026-03', source: 'authoritative',
    ranking: [{ uid: 'b', kills: 10 }, { uid: 'a', kills: 10 }]
  });
  assert.equal(result[0].uid, 'a');
  assert.throws(() => buildMonthlyAwards({
    month: '2026-03', source: 'authoritative',
    ranking: [{ uid: 'a', kills: 1 }, { uid: 'a', kills: 2 }]
  }), /duplicado/);
  assert.throws(() => buildMonthlyAwards({
    month: '2026-03', source: 'authoritative',
    ranking: [{ uid: 'a', kills: -1 }]
  }), /inteiros não negativos/);
});
