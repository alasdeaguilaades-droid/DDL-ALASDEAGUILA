# Security Specification — DDL Alas de Águila AD

## 1. Data Invariants
1. **Leader Identity Binding**: A user can only create, read, or update `/leaders/{leaderId}` and `/leaders/{leaderId}/private/{docId}` when `request.auth.uid == leaderId` and `request.auth.token.email_verified == true`.
2. **PII Isolation**: Email and phone of a leader are stored exclusively inside `/leaders/{leaderId}/private/contact`, never in `/leaders/{leaderId}`.
3. **Member Ownership & Sponsorship Consistency**: Every `/members/{memberId}` document must have `leaderUid == request.auth.uid` on create and remain immutable on update. If `sponsorMemberId != 'ROOT'`, the parent member `/members/{sponsorMemberId}` must exist and belong to the same `leaderUid`.
4. **Weekly Progress Referential Integrity**: Every `/weeklyProgress/{progressId}` document must reference an existing `/members/{memberId}` owned by `request.auth.uid`. Numeric counters (`audioDiarioCount`, `devocionalesCount`) must stay within `[0, 7]`.
5. **Evidence Payload Bounding**: Every `/evidences/{evidenceId}` document must be owned by `request.auth.uid` and `imageDataUrl` must start with `data:image/` and stay under `450000` characters to prevent resource poisoning.
6. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on both create and update.
7. **Live Teaching Isolation & Downline Scoping**: `/teachings/{teachingId}` can only be created/modified/deleted by its `hostUid == request.auth.uid`, and can only be read by the host, a member listed in `/teachings/{teachingId}/participants/{uid}`, or a verified downline leader whose `sponsorLeaderUid` or `uplineUids` contains `hostUid`. Slide payloads (`imageDataUrl`) are strictly bounded under `450000` characters, and whiteboard strokes in `/strokes/{strokeId}` require either `hostUid == request.auth.uid` or `allowDiscipleDraw == true` during an active `'En Vivo'` session.
8. **Teaching Invite Notification Authenticity**: `notifications` with `type == 'teaching_invite'` must reference an existing or atomically created `/teachings/{teachingId}` owned by `request.auth.uid` and a valid downline `recipientMemberId`.
9. **Virtual Devotional Host Eligibility & Public Viewer Isolation**: `/devotionals/{devotionalId}` can only be created by a verified user whose profile is `Pastor`, `Pastor de Filial`, or `Líder Pastoral` (via profile, linked member record without active temporary test override, or published `leaderPayouts` / `month_closure` notification). Public unauthenticated `list` queries are strictly limited to `/devotionals` documents with `status == 'En Vivo'` and zero PII, while single-doc `get` by known `devotionalId` also permits `'Finalizado'` so active spectators transition cleanly when the host ends the stream; no private collections (`leaders`, `members`, `offerings`, `workReports`, etc.) are ever readable publicly.
10. **Spectator Role & Emoji/Message Bounding**: Unauthenticated public guests joining `/devotionals/{devotionalId}` may only write `role == 'viewer'` presence (`uid == ''`) and `senderRole == 'viewer'` chat/emoji messages (`text.size() <= 180`, strict religious emoji allowlist) while `status == 'En Vivo'`, and may never modify panelists, stage focus (`activeStageUid`), or devotional status.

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
13. **Cross-Branch Whiteboard Hijack**: External UserC draws on `/teachings/t1/strokes/s1` or reads `/teachings/t1/slides/0` without being in `participants` or downline -> **DENIED**.
14. **Locked Whiteboard Injection**: Disciple writes to `/teachings/t1/strokes/s1` when `allowDiscipleDraw == false` -> **DENIED**.
15. **Public Guest Role Escalation**: Unauthenticated guest attempts to create `/devotionals/d1/presence/s1` with `role: "panelist"` or update `/devotionals/d1` `activeStageUid` -> **DENIED**.
16. **Ended Devotional List Scraping & Write Blocking**: Unauthenticated guest runs `list` on `/devotionals` for `status == 'Finalizado'` or writes messages/presence/signals to an ended devotional -> **DENIED**.
17. **Disallowed Emoji / Message Flood**: Spectator writes `/devotionals/d1/messages/m1` with `text` > 180 chars or non-religious emoji -> **DENIED**.


