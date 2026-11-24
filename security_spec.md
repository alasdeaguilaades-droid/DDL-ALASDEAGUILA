# Security Specification — DDL Alas de Águila AD

## 1. Data Invariants
1. **Leader Identity Binding**: A user can only create, read, or update `/leaders/{leaderId}` and `/leaders/{leaderId}/private/{docId}` when `request.auth.uid == leaderId` and `request.auth.token.email_verified == true`.
2. **PII Isolation**: Email and phone of a leader are stored exclusively inside `/leaders/{leaderId}/private/contact`, never in `/leaders/{leaderId}`.
3. **Member Ownership & Sponsorship Consistency**: Every `/members/{memberId}` document must have `leaderUid == request.auth.uid` on create and remain immutable on update. If `sponsorMemberId != 'ROOT'`, the parent member `/members/{sponsorMemberId}` must exist and belong to the same `leaderUid`.
4. **Weekly Progress Referential Integrity**: Every `/weeklyProgress/{progressId}` document must reference an existing `/members/{memberId}` owned by `request.auth.uid`. Numeric counters (`audioDiarioCount`, `devocionalesCount`) must stay within `[0, 7]`.
5. **Evidence Payload Bounding**: Every `/evidences/{evidenceId}` document must be owned by `request.auth.uid` and `imageDataUrl` must start with `data:image/` and stay under `450000` characters to prevent resource poisoning.
6. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on both create and update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: Write to `/leaders/userA` with `email_verified == false` -> **DENIED**.
2. **Cross-Tenant Leader Read**: UserB reads `/leaders/userA/private/contact` -> **DENIED**.
3. **UID Impersonation on Create**: UserB creates `/members/m1` with `leaderUid: "userA"` -> **DENIED**.
4. **Shadow Field Injection**: Create `/members/m1` with an extra `isAdmin: true` ghost key -> **DENIED** by `keys().hasOnly(...)`.
5. **Invalid Leadership Level Enum**: Create `/leaders/userA` with `leadershipLevel: "SuperAdmin"` -> **DENIED**.
6. **Orphaned Sponsorship Reference**: Create `/members/m2` with `sponsorMemberId: "non_existent_id"` -> **DENIED** by `exists()` check.
7. **Cross-Owner Sponsorship Hijack**: UserB creates `/members/m2` referencing `sponsorMemberId` belonging to UserA -> **DENIED** by `get()` owner check.
8. **Out-of-Bounds Educational Counter**: Create `/weeklyProgress/p1` with `audioDiarioCount: 999` -> **DENIED**.
9. **Immutable Owner Tampering**: Update `/members/m1` changing `leaderUid` -> **DENIED**.
10. **Client-Forged Timestamp**: Create `/evidences/e1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> **DENIED**.
11. **1MB+ Junk String / ID Poisoning**: Create `/members/aaaa...200chars` -> **DENIED** by `isValidId()`.
12. **Blanket List Query Scraping**: UserB runs `list` on `/members` without `where('leaderUid', '==', 'userB')` -> **DENIED** by `resource.data.leaderUid == request.auth.uid`.
