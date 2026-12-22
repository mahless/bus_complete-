# Firestore Security Specification — «أوتوبيس كومبليت»

## 1. Data Invariants & Relationship Mapping
- **Master Sources of Truth**:
  - `/users/{userId}`: Owned exclusively by `request.auth.uid == userId`. Contains no PII (`email`, `phone`, `address`). `uid` and `createdAt` are immutable after creation.
  - `/matchRecords/{matchId}`: Owned exclusively by `ownerId == request.auth.uid`. Immutable once created (`allow update: if false;`) to guarantee score integrity.
  - `/rooms/{roomCode}`: Owned exclusively by `hostUid == request.auth.uid`. Once `status == 'archived'` (terminal state), no further updates are permitted.
  - `/rooms/{roomCode}/players/{playerId}`: Master Gate enforces parent `/rooms/{roomCode}` existence via `get()` and checks `parent.hostUid == request.auth.uid` or self-ownership `playerId == request.auth.uid`.
- **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
- **Temporal Integrity**: All `createdAt`, `updatedAt`, and `joinedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Read/Write**: Any request with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Request with `email_verified: false` attempting admin or write -> `PERMISSION_DENIED`.
3. **Identity Spoofing on User Profile**: Creating `/users/userB` while signed in as `userA`, or setting `uid: "userB"` -> `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: Adding `isAdmin: true` or `role: "superadmin"` to `/users/{uid}` -> blocked by `keys().hasOnly(...)`.
5. **Immutable Field Tampering**: Updating `createdAt` or `uid` on `/users/{uid}` -> blocked by `affectedKeys().hasOnly(...)` & immutability check.
6. **Client Timestamp Forgery**: Setting `createdAt` or `updatedAt` to a past/future timestamp instead of `request.time` -> `PERMISSION_DENIED`.
7. **Oversized Display Name / Resource Poisoning**: `displayName` > 24 chars or document ID > 128 chars or containing invalid chars (`../`) -> blocked by `isValidId()` and `.size()` checks.
8. **Cross-User Match History Scraping**: Listing `/matchRecords` without filtering `ownerId == request.auth.uid` or reading another user's `/matchRecords/{id}` -> blocked by `resource.data.ownerId == request.auth.uid`.
9. **Tampering with Finished Match Score**: Attempting `update` on `/matchRecords/{matchId}` to inflate `winnerScore` -> blocked by `allow update: if false;`.
10. **Array Overflow / Denial of Wallet**: Sending `letters` array with > 15 items or `players` array with > 16 items in `/matchRecords/{matchId}` -> blocked by `.size() <= MAX` & element-type guard.
11. **Terminal Room State Mutation**: Updating `/rooms/{roomCode}` after `existing().status == 'archived'` -> blocked by terminal state lock.
12. **Orphaned Room Player Write**: Creating `/rooms/NONEXISTENT/players/{uid}` when parent room does not exist -> blocked by Master Gate `exists()`/`get()` check.

## 3. Titles System Invariants (`/userTitles` & `/userTitles/{userId}/processedMatches`)
- `/userTitles/{userId}` stores zero PII (`uid`, 3 integer counters, `equippedTitleId`, `highestTier`, `processedMatchCount`, timestamps). `allow list: if false;` prevents bulk scraping.
- Supports both Google Sign-In and Guest Anonymous Auth (`isSignedIn()`), matching `liveRooms`.
- Writes are strictly owner-only (`request.auth.uid == userId`).
- Initial creation must start all counters at `0`, `equippedTitleId: 'none'`, and `highestTier: 'none'`.
- Equipping a title enforces bronze threshold (`>= 5`) directly in Firestore rules so locked titles can never be equipped.
- Match recording enforces `+1` maximum increment per title counter per transaction, `processedMatchCount == existing().processedMatchCount + 1`, and exact `highestTier` consistency via `matchesHighestTier(incoming())`.
- `/userTitles/{userId}/processedMatches/{matchId}` is strictly owner-only (`get` and `list` scoped to `resource.data.uid == request.auth.uid`), create-once (prevents duplicate counting of any `matchId`), delete-disabled, and allows updating only `seenByOwner` monotonically from `false` to `true`.

