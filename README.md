# cneuromod.dash

Source of [dash.cneuromod.ca](https://dash.cneuromod.ca): a landing hub for Courtois NeuroMod with
live headline numbers, the datasets by cognitive category, and brainsprite tSNR/coverage viewers.

```bash
uv sync
uv run invoke fetch          # clone pinned upstreams into source_data/, fetch the MNI template
uv run invoke run --force    # headline -> sprites -> site (output_data/site, committed)
uv run invoke verify         # numbers match the tables; no third-party asset loads
uv run invoke serve          # http://localhost:8000 (the viewers do not work from file://)
```

Inputs are pinned in `invoke.yaml` and recorded in `source_data/MANIFEST.json`:
`cneuromod.all` (release 2026.12), `cneuromod.all.statistics` (numbers), `cneuromod.all.qa_figures`
(tSNR NIfTIs from `invoke run-tsnr-niftis`), plus the figure sources for the validation cards.
No number is typed into a template. Bump a pin deliberately, re-run, commit `output_data/site`.

Sprites, colour scaling and PNG encoding come from the brainsprite Python library (`viewer_substitute.fit`).

Dark theme and tokens ported from kitsumail.ai; Inter Variable is self-hosted (OFL, see
`static/inter-LICENSE.txt`); `static/brainsprite.js` is vendored from brainsprite 0.15.1, `main` (MIT).
