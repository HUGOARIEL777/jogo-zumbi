'use strict';

const { monthKey, buildMonthlyAwards } = require('./monthly-rewards');

function previousMonthKey(now = new Date()) {
  const current = monthKey(now);
  const [year, month] = current.split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

function assertMonthlyStatsAvailable(statDocuments) {
  if (!Array.isArray(statDocuments)) throw new TypeError('estatísticas precisam ser uma lista');
  if (statDocuments.length === 0) {
    throw new Error('Fechamento mensal bloqueado: nenhuma estatística autoritativa encontrada.');
  }
}

function rankPlayers(statDocuments) {
  assertMonthlyStatsAvailable(statDocuments);
  const seen = new Set();
  const players = statDocuments.map((doc) => {
    const uid = doc && typeof doc.id === 'string' ? doc.id : '';
    const data = doc && typeof doc.data === 'function' ? doc.data() : (doc && doc.data && typeof doc.data === 'object' ? doc.data : doc);
    const kills = data && data.kills;
    if (!uid || !Number.isSafeInteger(kills) || kills < 0) {
      throw new TypeError('Estatística autoritativa inválida.');
    }
    if (seen.has(uid)) throw new Error('UID duplicado nas estatísticas.');
    seen.add(uid);
    return { uid, kills };
  });
  return players.sort((a, b) => b.kills - a.kills || a.uid.localeCompare(b.uid));
}

function createMonthlyClosePlan(month, statDocuments) {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
    throw new TypeError('Mês inválido; use AAAA-MM.');
  }
  const ranking = rankPlayers(statDocuments);
  const awards = buildMonthlyAwards({ month, ranking, source: 'authoritative' });
  return { month, ranking: ranking.map((player, index) => ({
    ...player, position: index + 1
  })), awards };
}

module.exports = { previousMonthKey, assertMonthlyStatsAvailable, rankPlayers, createMonthlyClosePlan };
