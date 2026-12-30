'use strict';

const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { createKillEventHandler } = require('./kill-events');
const { previousMonthKey, createMonthlyClosePlan } = require('./monthly-close');

initializeApp();
const db = getFirestore();
const TIME_ZONE = 'America/Fortaleza';
const gameServerHmacSecret = defineSecret('GAME_SERVER_HMAC_SECRET');

// Endpoint aceita somente eventos HMAC emitidos pelo futuro servidor dedicado.
// O segredo nunca é exposto ao navegador/PeerJS.
const recordVerifiedKill = onRequest({
  region: 'southamerica-east1',
  secrets: [gameServerHmacSecret],
  maxInstances: 10
}, async (req, res) => {
  const handler = createKillEventHandler({ db, secret: gameServerHmacSecret.value() });
  await handler(req, res);
});

// A fonte estatística é escrita exclusivamente pelo backend (regras Firestore:
// nenhum cliente recebe permissão de escrita em estatisticas-mensais).
// Ainda falta implementar o motor autoritativo que alimentará essa coleção.
async function closePreviousMonth(now = new Date()) {
  const month = previousMonthKey(now);
  const statsRef = db.collection('estatisticas-mensais').doc(month).collection('jogadores');
  const snapshot = await statsRef.get();
  const plan = createMonthlyClosePlan(month, snapshot.docs);

  const writer = db.bulkWriter();
  const rankingRef = db.collection(`ranking-mensal-${month}`);
  for (const player of plan.ranking) {
    writer.set(rankingRef.doc(player.uid), {
      uid: player.uid,
      kills: player.kills,
      position: player.position,
      month,
      finalizedAt: FieldValue.serverTimestamp()
    });
  }
  await writer.close();

  // Cada item é permanente e usa ID determinístico. Reexecuções e concorrência
  // não sobrescrevem a data/concessão original nem duplicam o inventário.
  await Promise.all(plan.awards.map(async (award) => {
    const itemRef = db.collection('inventarios-premios')
      .doc(award.uid).collection('itens').doc(award.code);
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(itemRef);
      if (existing.exists) return;
      tx.create(itemRef, {
        code: award.code,
        month: award.month,
        position: award.position,
        awardId: award.id,
        grantedAt: FieldValue.serverTimestamp()
      });
    });
  }));

  const closeRef = db.collection('fechamentos-ranking-mensal').doc(month);
  await closeRef.set({
    month,
    players: plan.ranking.length,
    awards: plan.awards.length,
    completedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { month, players: plan.ranking.length, awards: plan.awards.length };
}

const monthlyRankingClose = onSchedule({
  schedule: '5 0 1 * *',
  timeZone: TIME_ZONE,
  region: 'southamerica-east1',
  retryCount: 3
}, async () => {
  await closePreviousMonth();
});

module.exports = { monthlyRankingClose, closePreviousMonth, recordVerifiedKill };
