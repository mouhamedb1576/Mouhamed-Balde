# Security Specification — Le Labyrinthe Kolda

## 1. Data Invariants
1. **User Profiles (`/users/{userId}`)**:
   - Strictly unique per `uid`, holding identity (`firstName`, `lastName`, `region`, `neighborhood`, `birthDate`, `birthPlace`, `phone`, `email`, `photoUrl`, `role`).
   - `get` strictly restricted to the owning user (`request.auth.uid == userId`) or `isAdmin()`; `list` strictly restricted to `isAdmin()`.
   - `uid` and `createdAt` are immutable after creation; `updatedAt` validated against `request.time`.
2. **User Notifications (`/userNotifications/{notifId}`)**:
   - Personal inbox alerts (`inquiry_interest`, `account_notice`) strictly scoped to `targetUid == request.auth.uid` or `isAdmin()`.
   - Contains **zero tenant phone numbers** so landlords and renters must coordinate exclusively through the mediator (`77 938 52 43`).
   - Creating an `inquiry_interest` notification requires `exists(/rooms/{roomId})` and matching `ownerUid == incoming().targetUid`.
3. **Rooms (`/rooms/{roomId}`)**:
   - Publicly readable catalog items containing **zero landlord PII** on all newly created documents.
   - Multi-photo gallery strictly bounded (`galleryUrls.size() <= 3`, `imageUrl <= 230000`, `galleryUrls[0] <= 200000`).
   - `verifiedOnSite` defaults to `false` for non-admins and may only be modified by `isAdmin()`.
4. **Room Private Contacts (`/roomPrivateContacts/{roomId}`)**:
   - Strictly isolated PII collection holding landlord `contactName` and `contactPhone`, readable only by `isAdmin()` or `ownerUid == request.auth.uid`.
   - Atomic batch pairing with `/rooms/{roomId}` enforced via `existsAfter` + `getAfter`.
5. **Rental Inquiries (`/rentalInquiries/{inquiryId}`)**:
   - Prospective tenant phone numbers isolated to `isAdmin()` and authenticated creators (`resource.data.authorUid == request.auth.uid`).

## 2. Dirty Dozen Payloads (Must All Yield `PERMISSION_DENIED`)
1. **Profile Snooping**: User A attempts `get` or `list` on `/users/userB_uid`.
2. **Inbox Hijack**: User A attempts `list` or `get` on `/userNotifications` belonging to User B.
3. **Notification Spam**: User A attempts `create` on `/userNotifications` with `type: 'inquiry_interest'` targeting User B for a non-existent `roomId`.
4. **Landlord PII Scraping**: Tenant attempts `list` or `get` on `/roomPrivateContacts`.
5. **Public Room PII Injection**: Landlord attempts `create` on `/rooms/r1` containing `contactPhone` or `contactName`.
6. **Self-Verification Privilege Escalation**: Landlord attempts `create` or `update` on `/rooms/r1` setting `"verifiedOnSite": true`.
7. **Orphaned Private Contact**: User attempts `create` on `/roomPrivateContacts/orphan1` without `/rooms/orphan1` in the same batch.
8. **Email Spoofing Admin Bypass**: User with `email == 'medzaa98@gmail.com'` and `email_verified == false` attempts admin read/write.
9. **Unbounded Gallery Flood**: Landlord attempts `create` on `/rooms/r1` with 6 gallery images or a 1MB string.
10. **Invalid Image URI Scheme**: User attempts saving `"photoUrl": "javascript:alert(1)"`.
11. **Status Skipping on Inquiry Create**: Submitting `/rentalInquiries/inq1` with `"status": "loue"`.
12. **Timestamp Forgery**: Submitting `"createdAt"` or `"updatedAt"` different from `request.time`.
