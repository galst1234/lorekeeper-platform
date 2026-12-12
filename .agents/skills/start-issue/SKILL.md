---
name: start-issue
description: Start work on a GitHub issue — create and check out a branch linked to the issue via `gh issue develop`, named `type/<issue-number>-short-description` — and open its pull request later with the branch name as the title. Use when beginning work on an issue (e.g. "start issue 42", "pick up #42") or when opening the PR for such a branch.
---

# Start work on an issue

Branches are created through GitHub so they're linked to the issue, which shows up in the issue's Development sidebar and lets GitHub close the issue when the PR merges. Don't create the branch with `git checkout -b` or `git switch -c`.

## 1. Read the issue

```bash
gh issue view <number> --json number,title,labels,body,state
```

Confirm the issue is open. Check that nothing is linked to it already:

```bash
gh issue develop --list <number>
```

If a branch already exists, check it out instead of creating another one.

## 2. Pick the branch name

Format: `<type>/<number>-<short-description>`, e.g. `feature/40-chronicle-in-world-dates`.

- **type**, chosen from the issue's labels and content:
  - `feature/`: new functionality
  - `bugfix/`: a defect fix
  - `hotfix/`: an urgent fix
  - `refactor/`: restructuring without behavior change
  - `chore/`: dependencies, tooling, CI

  If the issue is ambiguous between two types, ask.
- **short-description**: 2–5 lowercase, hyphen-separated words summarizing the issue title. Drop filler words ("add", "the", "a") unless they're needed for meaning.

## 3. Create the linked branch

Branch from the latest `main`:

```bash
git fetch origin
gh issue develop <number> --name <type>/<number>-<short-description> --base main --checkout
```

`--base main` also makes `main` the default base for `gh pr create` on this branch. Verify with `git branch --show-current`.

If the working tree has uncommitted changes, stop and ask before switching branches.

## 4. Opening the pull request (later)

Only when the user asks for a PR. The title is the branch name, verbatim:

```bash
gh pr create --title "$(git branch --show-current)" --base main --body "..."
```

In the body, reference the issue with `Closes #<number>` so it closes on merge.
