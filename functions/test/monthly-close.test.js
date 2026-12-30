'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { previousMonthKey, assertMonthlyStatsAvailable, rankPlayers, createMonthlyClosePlan } = require('../src/monthly-close');

test('calcula mês anterior usando o calendário de Fortaleza', () => {
  assert.equal(previousMonthKey(new Date('2027-01-01T03:05:00.000Z')), '2026-12');
  assert.equal(previousMonthKey(new Date('2027-02-01T03:05:00.000Z')), '2027-01');
  assert.equal(previousMonthKey(new Date('2026-12-01T03:05:00.000Z')), '2026-11');
});

test('bloqueia fechamento quando não há estatísticas autoritativas', () => {
  assert.throws(() => assertMonthlyStatsAvailable([]), /nenhuma estatística autoritativa/);
  assert.throws(() => createMonthlyClosePlan('2026-12', []), /nenhuma estatística autoritativa/);
});

test('ordena estatísticas verificadas por abates e desempata pelo UID', () => {
  assert.deepEqual(rankPlayers([
    { id: 'b', data: () => ({ kills: 20 }) },
    { id: 'a', data: () => ({ kills: 20 }) },
    { id: 'c', data: () => ({ kills: 50 }) }
  ]), [
    { uid: 'c', kills: 50 },
    { uid: 'a', kills: 20 },
    { uid: 'b', kills: 20 }
  ]);
});

test('monta ranking completo e prêmios permanentes somente para os três primeiros', () => {
  const plan = createMonthlyClosePlan('2026-12', [
    { id: 'uid-3', data: () => ({ kills: 30 }) },
    { id: 'uid-1', data: () => ({ kills: 100 }) },
    { id: 'uid-2', data: () => ({ kills: 70 }) },
    { id: 'uid-4', data: () => ({ kills: 10 }) }
  ]);
  assert.deepEqual(plan.ranking.map(p => [p.uid, p.position]), [
    ['uid-1', 1], ['uid-2', 2], ['uid-3', 3], ['uid-4', 4]
  ]);
  assert.deepEqual(plan.awards.map(a => [a.uid, a.code]), [
    ['uid-1', 'icone-campeao-dourado'],
    ['uid-1', 'skin-lendaria'],
    ['uid-1', 'skin-arma-lendaria'],
    ['uid-2', 'icone-segundo-prata'],
    ['uid-3', 'icone-terceiro-bronze']
  ]);
});

test('rejeita estatísticas inválidas ou UID duplicado', () => {
  assert.throws(() => rankPlayers([{ id: 'x', data: () => ({ kills: -1 }) }]), /inválida/);
  assert.throws(() => rankPlayers([
    { id: 'x', data: () => ({ kills: 1 }) },
    { id: 'x', data: () => ({ kills: 2 }) }
  ]), /duplicado/);
  assert.throws(() => createMonthlyClosePlan('2026-13', [{ id: 'x', data: () => ({ kills: 1 }) }]), /Mês inválido/);
});
