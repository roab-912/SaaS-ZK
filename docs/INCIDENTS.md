# Incident response template

Working draft dated November 2, 2026. Approve and exercise it before public exposure. This repository currently configures no on-call coverage or notification channel.

## Prepare

Name the incident lead and deputy, contacts at the hosting provider, Stripe, GitHub and issuers, and the people to inform. Maintain a contact channel independent of the SaaS. Define escalation criteria, evidence preservation methods and recovery objectives.

## Respond

1. Record detection time, symptoms, deployed version, known scope and uncertainties. Use UTC to correlate events.
2. Preserve logs and a consistent copy of relevant evidence with restricted access. Never copy secrets, invoices or witnesses into a public issue.
3. Contain the incident. Restrict network access if necessary, revoke affected sessions, withdraw approval of compromised keys and contact their issuers. Coordinate secret rotation with the owners.
4. Assess confidentiality, integrity, availability, affected users and dependencies. A valid proof alone cannot rule out compromise of the signer.
5. Have the responsible team determine reporting obligations and recipients under the regulations and contracts that actually apply. Record decisions and times. The SaaS never notifies authorities automatically.
6. Fix the issue, test in isolation, restore from a verified backup if necessary and obtain approval to resume service.
7. Monitor recovery and hold a review with named owners, deadlines and evidence of completed actions.

## Evidence available in Clair

Application events cover registration, sign-in, failed sign-in, sign-out, session revocation, changes to authorities and billing operations. They contain technical IDs and timestamps and require protection. They exclude passwords, email addresses, private keys, ZK witnesses and Stripe secrets.

The current logs alone provide no remote storage, immutability, guaranteed retention or alerts. Arrange collection outside the application host, individually assigned access and retention in line with the approved policy. If the machine is compromised, treat local logs as potentially incomplete or unreliable.

## Validation exercise

Using test accounts and a test database, simulate a stolen session, revoke all devices and verify that access fails. Revoke an authority and check that trust is withdrawn. Restore a backup in an isolated instance. Verify contact availability and the decision timeline. Keep a written report. The code review did not perform this organizational exercise.

See [ANSSI on NIS2](https://messervices.cyber.gouv.fr/nis2) and [Directive (EU) 2022/2555](https://eur-lex.europa.eu/eli/dir/2022/2555/oj).
