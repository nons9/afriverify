# AfriShield Decision: fraud intelligence design

Status: draft for review. Written 2026-12-18. Steps 0 and 1 are built (keyed hashes; POST /v1/risk/decide). Nothing else in section 8 is built yet.

## 1. Purpose

AfriVerify tells a company who someone is. AfriShield Decision tells a company what that person, device or
account is doing, and whether to proceed. A company sends an event (signup, login, payout, change of phone or
bank details) and gets back a score, a recommended action (allow, review, block) and the reasons.

Design stance: the engine recommends and the customer decides. It never labels a person a scammer on its own.
It is built for Nigeria first and for any country second, so country differences are configuration, not code.

## 2. What exists today

Found in the code (api/src):

- FraudGraph: hashed nodes for identities, devices and IP ranges, edges between them, updated by
  `POST /v1/identity/flag` and read on identity checks (`services/orbitshield/fraud-graph.service.ts`).
- Blacklist by phone, device, ID number, face hash (`services/blacklist.service.ts`).
- Risk rules on trust score, AML status and verification level (`services/risk-rules.service.ts`).
- Live ledger of access continuity, deep scan of images, community vouches, AML rescreening.
- Read endpoints under `/afrishield/*`.

Gaps: there is no single decision call, no "same ID used with different people" signal, no shared network
across customers with dispute handling, no reviewer workflow for reports, and (fixed in step 0) identifier
hashes were reversible.

## 3. What the research found

Confirmed from primary documents:

- NIST face recognition demographic report (NISTIR 8280): false positive rates are highest for West and East
  African faces, by a factor of about 100 against the best group in application photos. The most accurate
  algorithms were also among the most equitable. This matters most for one to many search ("same face, many
  IDs"), because a false match accuses a person.
- NIBSS 2023 Annual Fraud Landscape: fraud cases in Nigeria rose from 44,947 (2019) to 95,620 (2023) and losses
  from N2.9bn to N17.67bn. Social engineering is the leading technique.

Reported by news and vendors, not confirmed from primary sources (treat as indicative):

- Licensed NIN verification agents were reported to serve unapproved sub-agents, so lookups could return the
  owner's details to anyone with a NIN. NIMC denies a new breach and has ordered an investigation.
  Sources: TheCable (could not be opened by our reader), Nairametrics 2026-09-23.
- Deepfake fraud is rising across Africa (Sumsub: South Africa +165%, Ghana +74%, Nigeria +88%; Kenya overall
  identity fraud down 42%). Smile ID reports impersonation at about 65% of West African fraud attempts.
- NIBSS reports a 34% fall in fraud reporting in late 2025 and says offenders move to institutions that were
  not told. This is the case for sharing between companies.
- Nigeria's Person of Interest portal (13,417 listed, names and photos) exists for banks and law enforcement.
  Listing criteria, who can query it, and redress were not stated in the coverage we found.
- Cifas (UK) runs give to get sharing under a rulebook with audits. Singapore's COSMIC is statutory with
  objective red flag thresholds. We found nothing on how either handles disputes.
- The standard SIM swap and number verification APIs (CAMARA) are marked incubating with one to two operators.
  South Africa and Kenya have some availability. We did not find a Nigerian operator offering them.
- India's lesson (Aadhaar): the weak point is usually the agencies that store identity data after a check,
  not the central database. Masked numbers and virtual IDs reduce the damage.

Not done: history of competitors' pages and pricing (the Internet Archive was blocked in our environment).
Open: the legal basis for sharing fraud data between companies under NDPA and GAID, and under each other
country's law. The NDPA and GAID text could not be opened by our reader. This needs a lawyer's reading of the
official text before any sharing feature ships.

## 4. Threat model

| Threat | Today | Control |
| --- | --- | --- |
| Stored ID, phone or IP hashes reversed after a database leak | Plain SHA-256, reversible | Keyed HMAC, key outside the database (done, step 0) |
| Lookup returns the real owner's name to whoever typed the number | Not applicable to our API as designed | Answers only: match, no match, reasons. Never return a name or ID number from a decision call |
| Resold or sub-licensed access | Possible with API keys | Per key use binding, consent reference required per subject, query log visible to the subject |
| Deepfake injected past the camera | Liveness engine tests presentation attacks | Injection attack tests (CEN/TS 18099 style), device attestation, virtual camera checks |
| One face under many identities | Not built | One to many search with per population thresholds, reviewed by a person before any action |
| Fraud ring sharing devices | Graph exists | Hard links (ID, phone) separate from soft links (device, IP); soft links alone never block |
| Wrongful accusation | Not built | Evidence required, reviewer, notice to the subject, appeal, expiry |
| Insider misuse | Admin console exists | Role separation, reason on every lookup, append only audit |

## 5. Architecture

```
customer system
   | POST /v1/risk/decide  { event, subject_ref, signals{...}, consent_ref }
   v
 decision API  (auth, per key rate limit, idempotency key, request id)
   |-- signal collectors (parallel, each with a timeout and a "unavailable" result, never a crash)
   |     identity: ID reuse, name mismatch, verification level, AML status
   |     biometric: liveness result, injection flags, duplicate face candidates
   |     device and network: device reuse, emulator or root flags, IP range history
   |     graph: linked nodes, hashed fraud reports, network risk
   |     telecom: SIM swap and number verification where an operator offers it
   |     behaviour: velocity of attempts
   |-- policy engine (per customer, per country rule set, versioned)
   v
 { decision_id, score 0..100, action allow|review|block, reasons[], signals_used[], policy_version }
   |
   +--> append only decision log (inputs as hashes, outputs, policy version)
   +--> webhook (signed) when a case is opened or a report changes state
```

Rules for the response:

- Reasons are plain codes with a short sentence ("ID_REUSED_ACROSS_PEOPLE"), never raw data about another person.
- A signal that could not run is listed as unavailable and lowers confidence; it never silently counts as clean.
- The score is advisory. Only the customer's policy turns it into an action, and review is the default for
  anything involving a face match or a shared report.

### Signals (first release)

1. ID reuse: the same keyed ID hash linked to different verified people, phones or devices, or used more than a
   set number of times in a window.
2. Name mismatch: claimed name against the name on the verified record, scored with transliteration and
   ordering tolerance (Nigerian names are often reordered or abbreviated).
3. Duplicate face: candidate matches only, ranked, flagged for human review. Never auto blocked.
4. Device and network reuse: many identities on one device. Shared devices are common in families and shops, so
   this is a soft signal and cannot block alone.
5. Cross customer reports: see section 6.
6. Velocity: attempts per ID, phone, device and range over time.

## 6. Shared network (later phase)

Goal: a company learns "this was reported elsewhere" without learning who reported it or any detail about the person.

- Identifiers are keyed hashes. Each customer's query is hashed under a key held by AfriVerify, so customers
  cannot brute force each other's data. Research directions for stronger privacy: private set intersection and
  Bloom filter schemes.
- Give to get: a customer that never reports does not receive network signals (the Cifas model).
- A report needs: category, evidence reference, the reporter's identity, a reviewer, an expiry date and a review date.
- The subject can see that a report exists, why, and can dispute it. A disputed report is paused from scoring
  until reviewed, with a service time limit.
- Reports expire. Confirmed reports are kept for a set period; unconfirmed ones fall away sooner.
- Jurisdiction tags on every report: data from one country is only matched for customers and subjects allowed
  under that country's rules.

## 7. Country policy engine

Every country is a rule set, so adding one is configuration:

- lawful basis and consent requirements for each signal and for sharing
- retention period per data class
- data residency (where hashes and logs may be stored and matched)
- whether biometrics may be used, and for which purposes
- human review and notice rules for automated decisions
- which regulator filings apply (for example impact assessments)

Known differences from the research: Nigeria's NDPA gives a right not to be subject to solely automated
decisions with significant effects, with human intervention and contest rights (section 37); commentary says
an impact assessment is filed with the regulator. India's DPDP Act has no general legitimate interest basis and
restricts transfers. Kenya, South Africa and Brazil have their own rules. Fraud prevention exemptions in each
need checking against the official text.

## 8. Build order

0. Keyed hashes (done in this change). See section 10.
1. `POST /v1/risk/decide` over existing signals, with reasons, decision log, per customer policy, tests.
2. ID reuse and name mismatch signals. Needs a keyed lookup index on ID hashes (the new hashes make this safe).
3. Reviewer console and dispute workflow for reports.
4. Duplicate face candidates with per population thresholds. Gate: measured on African face sets first.
5. Injection attack testing and device attestation in the liveness path.
6. Shared network with give to get, subject notice and appeals. Gate: written legal review per country.
7. Customer dashboard, usage billing, sandbox with synthetic fraud cases.

## 9. Acceptance gates

- No automatic block on a face match or a shared report. Review first.
- Error rates published per country and per population before duplicate face goes live; thresholds set per
  population, not globally.
- Every decision reproducible from the decision log and the policy version.
- Sandbox cases covering each signal, so customers can test their handling.
- A named owner for disputes and a service time limit.

## 10. Step 0 notes: keyed identifier hashes

Done in this change. What changed:

- `src/utils/identifier-hash.ts`: `hashIdentifier(kind, value)` = HMAC-SHA-256 of the kind and the SHA-256 of the
  value, with a secret key from `IDENTIFIER_HASH_KEYS`. Without the key, a copy of the database cannot be used
  to recover an ID number or phone number.
- Used for ID numbers, phone numbers (blacklist, SMS log), device ids, user agents, IP addresses (audit,
  inquiry submissions), email recipients, and fraud graph nodes.
- Found and fixed on the way: the admin console stored phone and device blacklist entries as typed, in the
  clear, so they never matched the hashed lookups. All types now share one function (`blacklistValue`).
- Production refuses to start without `IDENTIFIER_HASH_KEYS`.
- `src/db/rekey-identifier-hashes.ts` converts existing rows without needing the original values (it wraps the
  stored SHA-256). Each column converts in one transaction and is recorded, so it runs once.

Not converted, on purpose: `verification_events.ip_hash` and `email_events.recipient_hash` (append only, the
database refuses updates; old rows should age out under the retention policy), and `live_ledger.ip_geohash`
(a coarse two octet region marker). Phone numbers are still stored in the clear in `verified_identities`
because the product needs them for OTP and lookups; reducing that is a separate decision.

Rollout order:

1. Generate a key and store it as `IDENTIFIER_HASH_KEYS` in the host secrets. Back it up outside the host.
   If it is lost, stored hashes can no longer be matched.
2. Deploy. Lookups accept both new and old hashes while `IDENTIFIER_HASH_ACCEPT_LEGACY=true`.
3. Set `IDENTIFIER_REKEY=dry-run` on the service and deploy: the deploy step runs the re-key and prints what it would change. Then set `IDENTIFIER_REKEY=run`, deploy, and remove the variable. By hand: `node dist/db/rekey-identifier-hashes.js --dry-run`, then `--run`.
4. Set `IDENTIFIER_HASH_ACCEPT_LEGACY=false`.
5. To rotate later: put a new key first, keep the old one listed, re-key, then remove the old one.

Between steps 2 and 3, some graph and ledger checks can briefly treat a known device as new. This is a short
window and only softens a signal.


## Step 1 notes: POST /v1/risk/decide

Built as designed: hard facts can block, soft or shared signals cap at review, unreadable signals are reported as
unavailable and lower confidence. Decisions are logged in `risk_decisions` (migration 072) with keyed hashes only.
The permission is `risk` and is opt-in. A developer turns it on or off per key with the switch on the API Keys page
(`PUT /v1/developer/keys/:id/risk`); the change applies immediately.

Known limits for now: continuity is recorded as a side effect (same as /identity/check); the policy is one default
version, per-country policy comes in a later step; there is no reviewer console or dispute path yet (steps 2 and 3).
