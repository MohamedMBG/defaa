# ADR 0006 - S3-Compatible Object Storage

- Status: Accepted
- Date: 2026-07-29

## Context

Document storage must support local development, production object storage,
versioning, access controls, malware scanning, and future export expiry.

## Decision

Use an S3-compatible storage abstraction. MinIO is the local development
service. Production storage provider and region remain deployment decisions.

## Alternatives Considered

- Storing legal documents on the application filesystem: rejected because it
  complicates scaling, backup, and access control.
- Storing document binaries in PostgreSQL: rejected for Release 1 because object
  storage better fits large immutable files.

## Consequences

- Upload workflows must quarantine files before they become available.
- Submitted and approved document versions must remain immutable.
- Storage access and downloads require audit events.
