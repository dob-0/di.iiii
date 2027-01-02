## The server images carry this repository's name

The two deploy workflows pushed `ghcr.io/<owner>/dii-server` and `dii-client`. A package belongs to the
repository that created it, and `GITHUB_TOKEN` of another repository may not write it, so a run in a
new or copied repository failed at "Build and push". They now push
`ghcr.io/<owner>/<repo>/dii-server` and `dii-client`.

- Changed with it: the three compose files, `scripts/di/probe.mjs`, `deploy/prune-images.sh`, the
  image check in `install-matrix.yml`, and two deploy notes. The variable `REGISTRY_USER` is now
  `dob-0/di.iiii`.
- Checked: the workflow and compose tests, the docs gate. The push itself is seen on the first run on dev.
