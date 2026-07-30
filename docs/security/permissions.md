# Permission Model

Real authorization is not implemented yet. The current web app shows permission
and dossier-access concepts with fictional data only.

Milestone 1 must enforce authorization on the server in this order:

1. Authenticated user.
2. Active cabinet membership.
3. Functional permission.
4. Dossier access rule.
5. Document confidentiality permission.
6. Field/action permission.

Until then, no prototype UI control should be described as a security boundary.
