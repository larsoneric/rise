# Content Packs

Source-of-truth JSON content (sports, programs, exercises, metrics, themes, xp-curve, achievements), per `architecture.md` §4/§10.

In production this directory is intended to be **its own git repo**, mounted read-only into the container at `CONTENT_PACKS_PATH` (default `/content-packs`). For local dev it lives here so the compose file's relative mount works out of the box.

Populated in M2 — see `tasks.md`.
