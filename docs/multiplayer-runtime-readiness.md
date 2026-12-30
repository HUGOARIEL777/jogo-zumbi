# Multiplayer runtime integration: readiness and blockers

## Current implementation boundary

The repository contains independent modules for the in-memory match engine, Firebase token gateway, WebSocket transport, Firestore match store, and tick scheduler. These modules are not yet composed into a production runtime. Do not deploy or expose the endpoint as a competitive game server until the requirements below are met.

## Persistence blocker

The current match engine stores rooms in a process-local Map. Its world contains Maps (players, zombies, combat state), while the Firestore store serializes values through JSON. Persisting the current engine object directly would silently lose Map contents and combat state. A production persistence adapter must define explicit, versioned encode/decode functions for:
- match metadata and player connection/sequence state;
- world grid, player entities, zombie entities and world tick;
- weapon ammunition and last-fire tick;
- deduplication ledger for verified zombie deaths;
- lifecycle status and timestamps.

The decoder must validate schema/version, bounds, IDs and referential integrity before restoring a room. Unknown schema versions must fail closed.

## Concurrency and durability requirements

1. Acquire a per-match lease or use a transaction/CAS version before advancing a tick.
2. Persist the complete next state and tick number atomically.
3. Persist a verified kill event and its monthly aggregate exactly once using a deterministic event ID (match ID + zombie ID).
4. Do not emit a successful snapshot/kill acknowledgement until the durable write succeeds.
5. Recover expired leases after process failure; prevent two hosts from advancing the same room.
6. Use a shared connection/room registry or durable membership records for multi-instance reconnects. A process-local WebSocket Set is not sufficient.
7. Add TTL/cleanup policy for abandoned waiting rooms and completed match state, while retaining the audit ledger required for anti-replay.

## Security requirements

- Verify Firebase ID tokens before accepting room commands and bind each socket to one UID.
- Do not trust client-provided UID, kills, damage, zombie IDs, ammo, positions, or match status.
- Authenticate the socket before accepting gameplay commands; do not repeatedly accept a different bearer token as a way to change socket identity.
- Validate the Origin allowlist against the actual test host and production host separately.
- Apply per-UID and per-IP rate limits, message schema validation, and connection limits at the hosting edge.
- Keep all server HMAC secrets in Secret Manager; never ship them to browser code.

## Required verification before test deployment

- Unit tests for encode/decode round trips including Maps and malformed documents.
- Firestore emulator tests for concurrent tick CAS, kill deduplication, crash/recovery, and expired leases.
- Multi-process integration test proving only one host owns a match.
- WebSocket integration test covering Firebase auth, reconnect, disconnect cleanup, and unauthorized origins.
- CI run green on the exact commit.
- Deploy only to the dedicated test project/host after explicit configuration review. Keep public Firebase and public GitHub Pages untouched.

## Current status

The modules are building blocks only. Firestore persistence is not wired into match-engine, the scheduler is not started by a hosted runtime, and no durable cross-instance lease/registry is implemented. Therefore restart recovery and production-grade multiplayer are not yet available.
