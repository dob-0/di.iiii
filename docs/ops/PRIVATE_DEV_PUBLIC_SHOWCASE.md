# Repository Visibility And Mirror Status

This document replaces the old "private dev + public mirror" model.

This repository starts with the code of 2 January 2027 as one first commit.

## Current Reality

- Primary repo: [dob-0/di.iiii](https://github.com/dob-0/di.iiii) (**public**; new versions of both sites are built from it)

## Active Workflow

```mermaid
flowchart LR
    dev["dob-0/di.iiii:dev"] --> devtier_env["dev.diiii.xyz"]
    dev --> main["dob-0/di.iiii:main"]
    main --> host["diiii.xyz"]
```

## Rules

- Treat `dob-0/di.iiii` as the only active collaboration lane.
- Keep deployment automation and release branches in `di.iiii`.
- Branch flow is `dev → main`. The dev tier (dev.diiii.xyz) is a GitHub Actions deploy environment (named `dev`), not a source branch.

## Legacy Note

Any references in older docs to "private working repo" vs "public mirror repo" are historical and should be interpreted using the current reality above.
