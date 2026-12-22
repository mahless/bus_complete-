import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules exists and enforces all Eight Pillars invariants', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf-8'));

  // 1. Default-deny catch-all
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. Every collection in blueprint has an explicit match block
  assert.ok(blueprint.firestore['/users/{userId}']);
  assert.ok(blueprint.firestore['/matchRecords/{matchId}']);
  assert.ok(blueprint.firestore['/rooms/{roomCode}']);
  assert.ok(blueprint.firestore['/rooms/{roomCode}/players/{playerId}']);
  assert.match(rules, /match \/users\/\{userId\}/);
  assert.match(rules, /match \/matchRecords\/\{matchId\}/);
  assert.match(rules, /match \/rooms\/\{roomCode\}/);
  assert.match(rules, /match \/players\/\{playerId\}/);

  // 3. Verified email gate on writes
  assert.match(rules, /request\.auth\.token\.email_verified == true/);

  // 4. Temporal integrity (request.time)
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);

  // 5. Validation blueprint helpers present on both create & update
  assert.match(rules, /isValidUserProfile\(incoming\(\), userId\)/);
  assert.match(rules, /isValidMatchRecord\(incoming\(\), matchId\)/);
  assert.match(rules, /isValidCloudRoom\(incoming\(\), roomCode\)/);
  assert.match(rules, /isValidCloudRoomPlayer\(incoming\(\), roomCode, playerId\)/);

  // 6. Strict key allowlists & action-based updates
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);

  // 7. Terminal state lock on rooms & immutable match records
  assert.match(rules, /existing\(\)\.status != 'archived'/);
  assert.match(rules, /allow update: if false;/);

  // 8. Secure list queries scoped to resource.data (zero blanket allow list)
  assert.match(rules, /allow list: if isSignedIn\(\) && resource\.data\.ownerId == request\.auth\.uid;/);
  assert.match(rules, /allow list: if isSignedIn\(\) && resource\.data\.hostUid == request\.auth\.uid;/);
  assert.doesNotMatch(rules, /allow read:\s*if isSignedIn\(\);/);
  assert.doesNotMatch(rules, /allow list:\s*if isSignedIn\(\);/);

  // 9. Master gate parent check on subcollection
  assert.match(rules, /get\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomCode\)\)/);

  // 10. LiveRooms collection security invariants (supports Google & Guest Anonymous auth + host claim guard)
  assert.ok(blueprint.firestore['/liveRooms/{roomCode}']);
  assert.match(rules, /match \/liveRooms\/\{roomCode\}/);
  assert.match(rules, /isValidLiveRoom\(incoming\(\), roomCode\)/);
  assert.match(rules, /allow list: if isSignedIn\(\) && request\.auth\.uid in resource\.data\.memberUids;/);
  assert.match(rules, /request\.time > existing\(\)\.updatedAt \+ duration\.value\(55, 's'\)/);
  assert.match(rules, /allow delete: if isSignedIn\(\)\s*&& isValidRoomCode\(roomCode\)\s*&& existing\(\)\.hostUid == request\.auth\.uid;/);

  // 11. Owner-only RoomActivityLog security invariants (append-only, zero non-admin reads)
  assert.ok(blueprint.firestore['/roomActivityLogs/{roomCode}']);
  assert.match(rules, /function isAdmin\(\)/);
  assert.match(rules, /request\.auth\.token\.email == 'hazemwel@gmail\.com'/);
  assert.match(rules, /match \/roomActivityLogs\/\{roomCode\}/);
  assert.match(rules, /isValidRoomActivityLog\(incoming\(\), roomCode\)/);
  assert.match(rules, /allow get: if isAdmin\(\) && isValidRoomCode\(roomCode\);/);
  assert.match(rules, /allow list: if isAdmin\(\);/);
  assert.match(rules, /allow delete: if isAdmin\(\) && isValidRoomCode\(roomCode\);/);
  assert.match(rules, /incoming\(\)\.playerNames\.hasAll\(existing\(\)\.playerNames\)/);
  assert.match(rules, /incoming\(\)\.memberUids\.hasAll\(existing\(\)\.memberUids\)/);

  // 12. UserTitles & processedMatches security invariants
  assert.ok(blueprint.firestore['/userTitles/{userId}']);
  assert.ok(blueprint.firestore['/userTitles/{userId}/processedMatches/{matchId}']);
  assert.match(rules, /match \/userTitles\/\{userId\}/);
  assert.match(rules, /match \/processedMatches\/\{matchId\}/);
  assert.match(rules, /isValidUserTitles\(incoming\(\), userId\)/);
  assert.match(rules, /isValidProcessedTitleMatch\(incoming\(\), userId, matchId\)/);
  assert.match(rules, /matchesHighestTitleTier\(data\)/);
  assert.match(rules, /canEquipTitle\(existing\(\), incoming\(\)\.equippedTitleId\)/);
  assert.match(rules, /incoming\(\)\.processedMatchCount == existing\(\)\.processedMatchCount \+ 1/);
  assert.match(rules, /existing\(\)\.seenByOwner == false/);
  assert.match(rules, /incoming\(\)\.seenByOwner == true/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/userTitles\/\$\(userId\)\)/);
});
