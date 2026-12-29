'use strict';

// Núcleo determinístico: não acessa Firestore e não autentica partidas.
// A camada chamadora só pode fornecer ranking após validação autoritativa no servidor.

const TIME_ZONE = 'America/Fortaleza';

function monthKey(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError('date precisa ser uma data válida');
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  return `${year}-${month}`;
}

const PRIZES_BY_POSITION = Object.freeze({
  1: Object.freeze(['icone-campeao-dourado', 'skin-lendaria', 'skin-arma-lendaria']),
  2: Object.freeze(['icone-segundo-prata']),
  3: Object.freeze(['icone-terceiro-bronze'])
});

function buildMonthlyAwards({ month, ranking, source } = {}) {
  if (source !== 'authoritative') {
    throw new Error('Ranking não autoritativo: premiação bloqueada.');
  }
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
    throw new TypeError('Mês inválido; use AAAA-MM.');
  }
  if (!Array.isArray(ranking)) throw new TypeError('ranking precisa ser uma lista');

  const seen = new Set();
  const eligible = ranking.map((entry) => {
    if (!entry || typeof entry.uid !== 'string' || !entry.uid.trim()) {
      throw new TypeError('Cada jogador precisa ter UID válido.');
    }
    if (!Number.isSafeInteger(entry.kills) || entry.kills < 0) {
      throw new TypeError('Abates precisam ser inteiros não negativos.');
    }
    if (seen.has(entry.uid)) throw new Error('UID duplicado no ranking.');
    seen.add(entry.uid);
    return { uid: entry.uid, kills: entry.kills };
  });

  // Desempate estável e explícito: UID em ordem lexicográfica.
  eligible.sort((a, b) => b.kills - a.kills || a.uid.localeCompare(b.uid));

  return eligible.slice(0, 3).flatMap((player, index) => {
    const position = index + 1;
    return (PRIZES_BY_POSITION[position] || []).map((code) => ({
      id: `${month}_${player.uid}_${code}`,
      uid: player.uid,
      month,
      position,
      code
    }));
  });
}

module.exports = { TIME_ZONE, monthKey, buildMonthlyAwards };
