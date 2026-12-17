# Security Specification — Le Labyrinthe Kolda

## 1. Data Invariants
1. **Rooms (`/rooms/{roomId}`)**:
   - Publicly readable catalog items containing no personal tenant PII.
   - Only verified admin (`medzaa98@gmail.com` with `email_verified == true` or document in `/admins/{uid}`) may create, update, or delete rooms.
   - `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on create and update.
   - `amenities` list is strictly bounded (`size() <= 10`) and element 0 (when non-empty) must be a string (`<= 40` chars).
2. **Rental Inquiries (`/rentalInquiries/{inquiryId}`)**:
   - Stores prospective tenant phone numbers (`renterPhone`) and names (`renterName`) — strictly classified as PII.
   - `read` (`get` and `list`) is strictly denied to anonymous users and other tenants; only verified admin (`isAdmin()`) or the authenticated creator (`isVerifiedUser() && resource.data.authorUid == request.auth.uid`) can read.
   - `create` validates exact field schema (`hasAll` & `hasOnly`), forces initial `status == 'nouveau'`, enforces `createdAt == request.time` and `updatedAt == request.time`, binds `authorUid` to `request.auth.uid` (when signed in) or `''` (when guest lead), and verifies `roomId == 'general'` or `exists(/databases/$(database)/documents/rooms/$(incoming().roomId))`.
   - `update` and `delete` are strictly restricted to `isAdmin()`, with terminal status locking (`loue` / `archive` locked unless overridden by `isAdmin()`) and `affectedKeys().hasOnly(...)` action partitioning.

## 2. Dirty Dozen Payloads (Must All Yield `PERMISSION_DENIED`)
1. **PII Blanket Read**: Unauthenticated or non-admin authenticated user attempts `list` on `/rentalInquiries` without `authorUid == request.auth.uid`.
2. **Cross-Tenant Get**: Authenticated non-admin user attempts `get` on `/rentalInquiries/{otherInquiryId}`.
3. **Email Spoofing Admin Bypass**: User with `email == 'medzaa98@gmail.com'` and `email_verified == false` attempts to read `/rentalInquiries` or create `/rooms/r1`.
4. **Shadow Field Injection on Inquiry Create**: Payload includes all valid inquiry fields plus `"isAdmin": true` or `"extra": "junk"`.
5. **Status Skipping on Inquiry Create**: Payload sets `"status": "loue"` instead of `"nouveau"` on creation.
6. **Author Spoofing on Inquiry Create**: Signed-in user A submits `"authorUid": "user_B_uid"`.
7. **Orphaned Room Reference**: Inquiry references non-existent `"roomId": "fake_room_999"`.
8. **ID Poisoning**: Creating `/rentalInquiries/bad$id!with*spaces` or a 300-character ID.
9. **Resource Exhaustion (1MB String)**: Creating an inquiry with a 5,000-char `moveInNote` or 200-char `renterPhone`.
10. **Invalid Phone Pattern**: Submitting `"renterPhone": "<script>alert(1)</script>"`.
11. **Timestamp Forgery**: Submitting `"createdAt"` in the past or future instead of `request.time`.
12. **Non-Admin Room Mutation**: Prospective tenant attempts to `update` or `delete` `/rooms/room-1` or change `priceMonthFcfa`.
