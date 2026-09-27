# Delivery agreement

What has to be settled in writing with a cabinet before its first real dossier
is entered. This is an operator checklist and a drafting basis, not a contract
and not legal advice; the signed document is the cabinet's and its lawyer's.

The technical gate lives in `docs/runbooks/first-client-delivery.md`. Passing it
proves the software works. This document covers the other half: what the cabinet
is buying, what it is not buying, who is responsible for what, and what happens
when the relationship ends.

## What is delivered

The feature catalogue is `docs/product/features.md`, and it is the reference the
agreement should point at rather than restate. In summary, a cabinet receives an
internal, Arabic-only, RTL law-firm system covering: identity and per-dossier
authorisation; clients and dispute parties as separate concepts; dossiers with
stages, tribunal references, and an explicit next action; hearings and their
outcomes; deadlines and tasks with reminders and two-person verification;
documents with malware scanning, versioning, and a status progression;
notification and enforcement copy requests with Arabic PDF and Word output; and
invoicing with numbering, optional TVA, and partial payments.

It is installed on one host the cabinet controls, described in
`docs/runbooks/deployment.md`.

## What is not delivered

State these as exclusions, because a cabinet will otherwise assume them:

- **No client portal, public case tracking, or lawyer directory.** The product
  is internal software; this is a scope decision, not a missing feature
  (`AGENTS.md` §1.1, ADR 0007).
- **No legal advice and no legal research.** `LEGAL_RESEARCH_ENABLED` is off by
  default. The bundled corpus is `IMPORTED_UNVERIFIED`: extracted from official
  PDFs and never read back article by article against the publication, and two
  of the codes a Moroccan firm reaches for first have no text at all. Nothing
  about legal answering may be sold or demonstrated as delivered until a lawyer
  has read the corpus and accepted it in writing.
- **No general template editor, report builder, or archive browser.** These are
  named as later work, not as delivered capability.
- **No high availability.** One machine. An outage is an outage, and recovery is
  a restore whose measured duration is recorded at the delivery rehearsal.
- **No automatic cabinet-wide export.** There is no "export everything" button.
  An export is produced by the operator as a database dump plus a document
  snapshot; see [Ending the relationship](#ending-the-relationship).

## Licence and renewal

The licence is a signed offline file bound to the cabinet identifier, with an
expiry the two parties agree (`docs/runbooks/licensing.md`). Fix in writing:

- the term and the renewal price;
- how much notice precedes an expiry, and who sends it;
- that an expired licence leaves the cabinet reading its own records and blocks
  writes — it never deletes, withholds, or encrypts data;
- that a billing dispute is never settled by touching cabinet data.

## Support

Agree and write down, because "we'll be available" is not an arrangement:

- the channel and the hours;
- the response target per severity, using the S1/S2/S3 levels in
  `docs/security/incident-response.md` so both sides read them the same way;
- who at the cabinet may raise an S1, and who the operator contacts back;
- what the cabinet does during an outage. A law firm has hearing dates that do
  not move: the answer is normally that deadlines and hearings for the coming
  weeks are kept outside the system as well, and this is the cabinet's decision
  to make knowingly rather than to discover during the first outage.

## Backups and who holds them

The stack writes a paired database and document backup to a host directory
(`infra/scripts/backup-pair.sh`). That pair survives a bad migration and
nothing else. Splitting responsibility explicitly:

- Who runs the off-host encrypted copy, where it lives, and who holds the key.
- Retention, and whether any copy leaves Morocco. Say so plainly if it does; a
  cabinet holding privileged files may not accept it.
- How often a restore is rehearsed after delivery, not only at delivery.
- Recovery duration measured at the last rehearsal, restated when it changes.

## Data protection

The cabinet is the data controller; the operator is a processor acting on its
instructions. Under loi 09-08, processing personal data is declared to the CNDP
by the controller. Before the first real dossier:

- The cabinet's CNDP declaration covers the processing this system performs.
- A written processing agreement exists between cabinet and operator, naming the
  purpose, the categories of data, the operator's access to the host, the
  sub-processors if any, the security measures, the breach-notification duty,
  and what happens to data at the end.
- The operator's own access is stated honestly. Host credentials mean the
  operator can read cabinet data; the agreement should say when that access is
  used, that it is used only on the cabinet's instruction outside emergencies,
  and that it is recorded.

None of this is a step the software performs, and none of it can be inferred
from a passing test suite.

## Ending the relationship

Agree in advance, while nobody is annoyed:

- The cabinet gets a complete copy: a database dump plus the matching document
  snapshot from the same backup stamp, handed over encrypted.
- How long the operator keeps anything afterwards, and the written confirmation
  that it was destroyed.
- That the cabinet's data is the cabinet's, in every case, including
  non-payment.

## Before signing

- [ ] Feature scope and exclusions above are in the written agreement.
- [ ] Legal answering is disabled, and nothing about it was demonstrated as
      delivered.
- [ ] Licence term, price, renewal notice, and expiry behaviour agreed.
- [ ] Support channel, hours, severities, and outage continuity agreed.
- [ ] Off-host backup ownership, location, retention, and key holder agreed.
- [ ] CNDP declaration made by the cabinet; processing agreement signed.
- [ ] Termination export and destruction terms agreed.
- [ ] `docs/runbooks/first-client-delivery.md` passed, with evidence recorded in
      `docs/runbooks/delivery-evidence-log.md`.
