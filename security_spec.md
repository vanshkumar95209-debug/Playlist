# Verve Audio Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections is strictly owned by `userId == request.auth.uid` with `request.auth.token.email_verified == true`.
2. Zero PII (email, phone, address) is stored in Firestore documents; user identity lives solely in Firebase Authentication.
3. A `PlaylistItem` under `/users/{userId}/playlists/{playlistId}/items/{trackId}` cannot exist without its parent playlist document existing and being owned by `request.auth.uid` (Master Gate).
4. All document IDs (`userId`, `trackId`, `playlistId`, `bookmarkId`) strictly match `^[a-zA-Z0-9_\-]+$` and `<= 128` characters.
5. All string fields enforce explicit `.size()` bounds and enum fields enforce strict allowlists.
6. All `createdAt` timestamps must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on create and update.

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uid1/favorites/track1` with `auth = null`.
2. **Cross-User Read**: `GET /users/uid2/favorites/track1` authenticated as `uid1`.
3. **Unverified Email Write**: `CREATE /users/uid1/favorites/track1` where `email_verified = false`.
4. **Identity Spoofing on Create**: `CREATE /users/uid1/favorites/track1` with `{ ownerId: "uid2", ... }`.
5. **Shadow Ghost Field Injection**: `CREATE /users/uid1/playlists/pl1` including extra field `isAdmin: true`.
6. **ID Poisoning**: `CREATE /users/uid1/favorites/../../../etc` or 200-char ID.
7. **Oversized String Payload (Denial of Wallet)**: `CREATE /users/uid1/favorites/track1` with `title` of length 201+.
8. **Invalid Enum Value**: `CREATE /users/uid1/favorites/track1` with `source: "youtube_rip"`.
9. **Client-Forged Timestamp**: `CREATE /users/uid1/playlists/pl1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Immutable Field Tampering on Update**: `UPDATE /users/uid1/playlists/pl1` attempting to modify `ownerId` or `createdAt`.
11. **Value Poisoning on Update**: `UPDATE /users/uid1/playlists/pl1` setting `name: 12345` or empty string `""`.
12. **Orphaned PlaylistItem Write**: `CREATE /users/uid1/playlists/nonexistent/items/track1` when parent playlist doc does not exist.
