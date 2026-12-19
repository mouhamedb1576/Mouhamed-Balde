# Security Specification — Le Labyrinthe Kolda

## 1. Data Invariants
1. **User Profiles (`/users/{userId}`)**:
   - Strictly unique per `uid`, holding identity (`firstName`, `lastName`, `region`, `neighborhood`, `birthDate`, `birthPlace`, `phone`, `email`, `photoUrl`, `role`).
   - `get` strictly restricted to the owning user (`request.auth.uid == userId`) or `isAdmin()`; `list` strictly restricted to `isAdmin()`.
   - `uid` and `createdAt` are immutable after creation; `updatedAt` validated against `request.time`.
   - `phoneVerified` defaults to `false` for non-admins and may only be certified `true` by `isAdmin()`; changing `phone` resets `phoneVerified` to `false` for non-admins.
2. **User Notifications (`/userNotifications/{notifId}`)**:
   - Personal inbox alerts (`inquiry_interest`, `account_notice`) strictly scoped to `targetUid == request.auth.uid` or `isAdmin()`.
   - Contains **zero tenant phone numbers** so landlords and renters must coordinate exclusively through the mediator (`77 938 52 43`).
   - Creating an `inquiry_interest` notification requires `isVerifiedUser()`, `exists(/rooms/{roomId})`, and matching `ownerUid == incoming().targetUid`.
3. **Rooms (`/rooms/{roomId}`)**:
   - Publicly readable catalog items containing **zero landlord PII** on all newly created documents.
   - Multi-photo gallery strictly bounded (`galleryUrls.size() <= 3`, `imageUrl <= 230000`, `galleryUrls[0] <= 200000`).
   - `verifiedOnSite` defaults to `false` for non-admins and may only be modified by `isAdmin()`.
4. **Room Private Contacts (`/roomPrivateContacts/{roomId}`)**:
   - Strictly isolated PII collection holding landlord `contactName` and `contactPhone`, readable only by `isAdmin()` or `ownerUid == request.auth.uid`.
   - Atomic batch pairing with `/rooms/{roomId}` enforced via `existsAfter` + `getAfter`.
5. **Rental Inquiries (`/rentalInquiries/{inquiryId}`)**:
   - Prospective tenant phone numbers isolated to `isAdmin()` and authenticated creators (`resource.data.authorUid == request.auth.uid`).
   - Creating an inquiry strictly requires `isVerifiedUser()` and `incoming().authorUid == request.auth.uid` (no anonymous spam).
6. **Direct Chat (`/conversations/{userId}` and `/messages/{messageId}`)**:
   - Strictly private 1-to-1 threads between owning member (`request.auth.uid == userId`) and `isAdmin()`.
   - Messages are immutable (`allow update: if false`), role-verified, and atomically paired with the parent conversation via `existsAfter`.

## 2. Dirty Dozen Payloads (Must All Yield `PERMISSION_DENIED`)
1. **Profile Snooping**: User A attempts `get` or `list` on `/users/userB_uid`.
2. **Phone Self-Certification**: Non-admin attempts `create` or `update` on `/users/userA_uid` setting `"phoneVerified": true` (or swapping `phone` while retaining `true`).
3. **Inbox Hijack**: User A attempts `list` or `get` on `/userNotifications` belonging to User B.
4. **Notification Spam**: User A attempts `create` on `/userNotifications` with `type: 'inquiry_interest'` targeting User B for a non-existent `roomId`.
5. **Landlord PII Scraping**: Tenant attempts `list` or `get` on `/roomPrivateContacts`.
6. **Public Room PII Injection**: Landlord attempts `create` on `/rooms/r1` containing `contactPhone` or `contactName`.
7. **Self-Verification Privilege Escalation**: Landlord attempts `create` or `update` on `/rooms/r1` setting `"verifiedOnSite": true`.
8. **Orphaned Private Contact**: User attempts `create` on `/roomPrivateContacts/orphan1` without `/rooms/orphan1` in the same batch.
9. **Email Spoofing Admin Bypass**: User with `email == 'medzaa98@gmail.com'` and `email_verified == false` attempts admin read/write.
10. **Anonymous Inquiry Spam**: Unauthenticated client attempts `create` on `/rentalInquiries/inq1` with `authorUid: ""`.
11. **Invalid Image URI Scheme**: User attempts saving `"photoUrl": "javascript:alert(1)"`.
12. **Timestamp Forgery**: Submitting `"createdAt"` or `"updatedAt"` different from `request.time`.

