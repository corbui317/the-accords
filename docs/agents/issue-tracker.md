# Issue tracker

Issues for this repo live in GitHub Issues on `corbui317/the-accords` and are read and written with the `gh` CLI (`gh api` works everywhere).

- A **spec** is an issue labelled `spec`. It describes one milestone end to end.
- A **ticket** is an issue labelled `ticket` that is a sub-issue of its spec. Its "Blocked by" section lists the tickets that must be closed before it starts.
- Work the frontier: any open ticket whose blockers are all closed. Within a milestone, lower ticket numbers come first.
- A ticket is closed by the pull request that implements it (`Closes #N` in the PR body).
- PRs as a request surface: off.

No Claude attribution anywhere: no Co-Authored-By or Claude-Session trailers, no "Generated with Claude Code" lines. Commit as `corbui317 <90984387+corbui317@users.noreply.github.com>`. Branch names must not contain "claude".
