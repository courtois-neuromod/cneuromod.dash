# cneuromod.dash

Source of [dash.cneuromod.ca](https://dash.cneuromod.ca): a landing hub for Courtois NeuroMod with
live headline numbers, the datasets by cognitive category, brainsprite tSNR/coverage viewers, and
the Friends player demo.

```bash
uv sync
uv run invoke fetch          # clone pinned upstreams into source_data/, fetch the MNI template
uv run invoke run --force    # headline -> sprites -> players -> site (output_data/site, committed)
uv run invoke verify         # numbers match the tables; no third-party loads; player and size budgets
uv run invoke serve          # http://localhost:8000, with HTTP Range (the player seeks its mp4)
```

Inputs are pinned in `invoke.yaml` and recorded in `source_data/MANIFEST.json`:
`cneuromod.all` (its commit is shown in the page footer), `cneuromod.all.statistics` (numbers), `cneuromod.all.qa_figures`
(tSNR NIfTIs from `invoke run-tsnr-niftis`), `friends.dash`, `movie10.dash`, `ood.dash`, `shinobi.dash`, `mario.dash`, `mariostars.dash` and `mario3.dash` (the embedded
demo players and demo bundles), `floc.dash`, `retinotopy.dash` and `things.dash` (static players), plus the figure sources for the validation cards.
No number is typed into a template. Bump a pin deliberately, re-run, commit `output_data/site`.

The landing page plays the dataset's announcement video from the site itself (no YouTube embed,
so no third-party load; the YouTube copy is linked under it). Its 1080p render in
`../cneuromod.video` is not tracked there, so `uv run invoke run-video` encodes it once to 720p into
`static/video/` (committed, about 8 MB, with a poster from the title card and a provenance json
holding the source's sha256 and commit). Re-run it with `--force` after a new render.

Each category page is a dataset selector: one tab per dataset, labelled with its maturity emoji
(the level, its definition and the dataset's note on hover), and a short overview in the panel
(blurb, fMRI hours, documentation link). `movies.html#friends` deep-links to a tab.

Players are config entries (`players:` in `invoke.yaml`): `run-players` copies a prebuilt player
to `site/<id>/` and its demo bundle to `site/<id>/bundle/`, and lists them in
`site/data/players.json`; the matching dataset card links to it with an "Open the demo"
button, and the entry's `caption` is the line under that button. The Friends player comes from friends.dash's tracked `output_data/demo_player/` and
`output_data/demo/` (sub-03, six blurred, silent 60 s clips played at 4x), with its own pinned brainsprite build.
Its brain lane opens on the cortical surface (an fsaverage montage, rendered at dpi 200) and switches to the volume
(three slices over the 1 mm MNI152NLin2009cAsym T1, every parcel including subcortex and cerebellum) with its `surface | volume` control.
The video carries the annotations of the events lane: the sentence being said as a subtitle that fills word by word as it is spoken, the
current scene, and a flash at each shot cut, in the colour of their rows (an `annotations` checkbox hides them).
The movie10 player comes the same way from movie10.dash (sub-01, one 60 s clip per film, the
speech track only: subtitles from the movie10.annotations transcripts, no scenes or shot cuts).
The ood player comes the same way from ood.dash (sub-01, one 60 s clip per source, the first
part of each of the six films and programs): subtitles from the ood.annotations transcripts, in
French for Passe-Partout and none for the silent Chaplin film; the 4:3 sources (Chaplin,
Passe-Partout) sit between black bars in the 16:9 frame; ood has no physiology, so no physio lane.
The Shinobi player comes from shinobi.dash (sub-01, three 60 s clips that each cross a change of
level, the gameplay sharp and silent): each run's video is its replays put back on the run clock,
the current level shows as a chip, hits, kills, deaths, level starts and clears flash as badges,
and the button presses scroll as a piano roll under the same cursor as the physiology.
The Mario player comes from mario.dash (sub-01, one 60 s clip per level: World 1-1, 1-2, 4-1 and
5-1, sharp and silent), built the same way as the Shinobi one, with one addition: the game events
are narrated as captions, the subtitle being the description of each event in the dataset's
events sidecar (`task-mario_events.json`), one at a time; kills, hits, deaths, coins, power-ups
and clears flash as badges.
The mariostars player comes from mariostars.dash (sub-01, the *Super Mario All-Stars* remake,
256x224), built like the Mario one, with four 60 s clips that each cross a change of level
(after a clear, a game over and a warp zone); mariostars has no physiology, so it has no physio lane.
The Mario 3 player comes from mario3.dash (sub-01, *Super Mario Bros. 3*, 240x224), built like
the mariostars one, with four 60 s clips of busy play (World 1-2 and 1-3, World 4-1 and 4-2, the
World 7 airship, World 5-8 and 7-3); levels can be named ("World 7 Airship"), goal cards flash as
a badge, and mario3 has no physiology either.
All seven players open on parcel 174 (`7Networks_LH_DorsAttn_Post_3`), and the selected parcel
is outlined in white on the brain, on the surface and in the volume. All seven dashboards build on the same shared code,
cndash (`courtois-neuromod/cneuromod.dash.code`). The atlas backgrounds (the MNI template,
`bg.webp` at WebP q85, and the surface montage `surf_bg.png`) are the same in every player:
`run-players` moves them to `site/shared/templates/<sha8>/`, one copy per content hash, and
points each bundle's `parcels.json` `bg_file` at it (bundle format `0.8.0`; an older bundle keeps
its own copies). A new demo thus adds about 2 MB, its own videos, labels and data. `verify` checks each
demo bundle is complete, its backgrounds are in `shared/`, it is under its size budget and has no
audio track, and that the whole site stays under `site_budget_bytes`.

A player with `kind: static` is a self-contained site built by its own repo: `run-players` copies
its `player_dir` to `site/<id>/` as is (no bundle, no `config.json`, no shared templates), and
`verify` checks its size budget. Two players are static, both linked from the Functional
localizers page. The fLoc ROI viewer (`site/floc/`, from floc.dash's `output_data/site`) shows the
face, place and body areas of sub-01, sub-02 and sub-03 with their t-maps; its flat map opens
zoomed on the ROIs, with a thumbnail of the whole map. The retinotopy pRF
viewer (`site/retinotopy/`, from retinotopy.dash's `output_data/site`) shows the polar angle,
eccentricity and pRF size of sub-01, sub-02, sub-03 and sub-05, measured (analyzePRF) and inferred
(Neuropythy), with the twelve visual areas. Both use volume, surface and flat-map views, and each
has a paradigm tab. A third static player, the THINGS image viewer (`site/things/`, from
things.dash's `output_data/site`), is linked from the Taskscapes page: for each face, place and
body area of sub-01, sub-02, sub-03 and sub-06, the THINGS images with the strongest response, and
the whole-brain response to each. The THINGS photographs may not be redistributed, so it never
ships them: each image card shows an openly licensed copy or close picture (credited), the
public-domain THINGSplus picture of the concept, or a text card.

Sprites, colour scaling and PNG encoding come from the brainsprite Python library (`viewer_substitute.fit`).

Dark theme and tokens ported from kitsumail.ai; Inter Variable is self-hosted (OFL, see
`static/inter-LICENSE.txt`); `static/brainsprite.js` is vendored from brainsprite 0.15.1, `main` (MIT).
