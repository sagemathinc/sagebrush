# Security policy

## Status: early alpha

Sagebrush is in **early alpha, before launch**, and is **not yet
security-hardened**. Don't store anything sensitive in it.

The normative goals, trust boundaries, weaker modes, and current status are in
[SECURITY-MODEL.md](SECURITY-MODEL.md). The detailed design, reviews, and fixes
are in [design/security.md](design/security.md) and the other notes in
[design/](design/).

## Reporting a vulnerability

Report suspected vulnerabilities in existing code, in a published version, or in
a site or service we run, **privately**, with
[GitHub's private vulnerability reporting form](https://github.com/sagemathinc/sagebrush/security/advisories/new).
If you can't use that form, email
[security@cocalc.ai](mailto:security@cocalc.ai).

Include enough for us to understand and reproduce the issue: the affected
component, the impact, the steps to reproduce it, and any relevant logs or
screenshots. Leave out credentials, personal data, and data that belongs to
other people.

Don't disclose the issue in a public issue, discussion, pull request, commit, or
branch before you have coordinated that with the maintainers. We aim to
agree with the reporter on when to disclose it, once it is repaired.

## Exception: issues a pull request itself introduces

An issue **introduced by an unmerged public pull request itself** is an ordinary
review finding, as long as the affected code hasn't been released or deployed
where others use it. Discuss and fix it in that pull request; no private report
is needed. Running the pull request in a developer's own test environment
doesn't count as deploying it.

The exception doesn't apply if the issue:

- was there before the pull request, even if it was found while reviewing it;
- also affects existing code, a published version, or a site or service we run;
- has already exposed real credentials or user data.

If you aren't sure about the cause or the scope, report it privately first.

## Automated reviewers

If a possible weakness isn't covered by the exception above, or you aren't sure,
report it privately, by the form or the email address above. If you also comment
in public, give no location, kind of issue, severity, steps, code or fix, and say
only: "Possible security concern in code this PR touches; maintainers: please
follow up privately per SECURITY.md."
