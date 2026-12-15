import json
import subprocess
from pathlib import Path

from invoke import Exit, task


def _git(*args, cwd=None):
    return subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True
    ).stdout.strip()


def _upstream(c):
    return c.config.get("upstream", {})


def _src(c, name):
    return Path(_upstream(c)[name]["output_dir"])


@task(help={
    "source": "Override the checkout to clone from, as name=path (repeatable via comma).",
})
def fetch(c, source=None):
    """
    Clone each upstream repo at its pinned ref and fetch the MNI template.

    Clones from the local `source` checkout when it exists (else from `url`), checks out the
    pinned `ref`, and records the commits in source_data/MANIFEST.json. Existing clones are
    re-pointed to the pin, never advanced.
    """
    overrides = dict(kv.split("=", 1) for kv in source.split(",")) if source else {}
    manifest = {}
    for name, spec in _upstream(c).items():
        dest = Path(spec["output_dir"])
        local = overrides.get(name) or spec["source"]
        origin = str(Path(local).resolve()) if Path(local).is_dir() else spec["url"]
        if spec.get("link"):
            if not Path(local).is_dir():
                raise Exit(f"{name}: needs a local checkout at {local} (`link: true`)")
            head = _git("rev-parse", "HEAD", cwd=local)
            want = _git("rev-parse", spec["ref"], cwd=local)
            if head != want:
                raise Exit(f"{name}: {local} is at {head[:7]}, pin is {spec['ref']} ({want[:7]})")
            if dest.is_symlink() or dest.exists():
                if dest.is_symlink():
                    dest.unlink()
                else:
                    import shutil

                    shutil.rmtree(dest)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.symlink_to(Path(local).resolve())
            manifest[name] = {"ref": spec["ref"], "commit": head, "origin": spec["url"]}
            print(f"🔗 {name} @ {head[:7]} (linked)")
            continue
        if not (dest / ".git").exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            print(f"📥 cloning {name} from {origin}")
            _git("clone", "--no-checkout", str(origin), str(dest))
        else:
            _git("fetch", "--tags", str(origin), cwd=dest)
        _git("checkout", "-q", "--detach", spec["ref"], cwd=dest)
        manifest[name] = {
            "ref": spec["ref"],
            "commit": _git("rev-parse", "HEAD", cwd=dest),
            "origin": spec["url"],
        }
        print(f"✅ {name} @ {manifest[name]['commit'][:7]}")

    from analysis.sprites import fetch_mni152

    fetch_mni152(Path(c.config.get("source_data_dir")) / "nilearn")

    manifest["release_tag"] = c.config.get("release_tag")
    Path(c.config.get("source_data_dir"), "MANIFEST.json").write_text(
        json.dumps(manifest, indent=2) + "\n"
    )


@task
def run_headline(c):
    """Read the statistics tables and write output_data/site/data/headline.json."""
    from analysis.headline import build_headline

    path = build_headline(_src(c, "statistics"), _src(c, "cneuromod_all"),
                          Path(c.config.get("site_dir")))
    print(f"💾 {path}")


@task
def run_sprites(c):
    """Turn the qa_figures tSNR NIfTIs into brainsprite sprite PNGs + params JSON."""
    from analysis.sprites import build_sprites

    build_sprites(
        _src(c, "qa_figures") / "output_data" / "tsnr_maps",
        Path(c.config.get("source_data_dir")) / "nilearn",
        Path(c.config.get("site_dir")),
        c.config.get("tsnr"),
        c.config.get("coverage"),
    )


@task(help={"force": "Re-encode even if static/video/ already has the video."})
def run_video(c, force=False):
    """Encode the announcement video (config `video`) into static/video/, with its poster."""
    from analysis.video import encode_video

    encode_video(c.config.get("video"), Path("static") / "video", force=force)


@task
def run_site(c):
    """Render templates/ with Jinja2 into output_data/site/ and copy static/."""
    from analysis.site import build_site

    build_site(
        Path(c.config.get("site_dir")),
        {name: _src(c, name)
         for name in ("qa_figures", "connectome_stats", "anat_stability", "paper")},
        video=c.config.get("video"),
    )


@task
def run_players(c):
    """Copy each dataset dashboard's demo player and bundle into output_data/site/<id>/."""
    from analysis.players import build_players

    site = Path(c.config.get("site_dir"))
    headline = json.loads((site / "data" / "headline.json").read_text())
    known = [d["name"] for cat in headline["categories"] for d in cat["datasets"]]
    build_players(site, c.config.get("players", []),
                  {name: _src(c, name) for name in _upstream(c)}, known)


@task(pre=[run_headline, run_sprites, run_players, run_site])
def run_all(c):
    pass


@task(help={"force": "Delete generated site files first."})
def run(c, force=False):
    """Full pipeline: headline -> sprites -> players -> site. Run `invoke fetch` first."""
    if force:
        clean(c)
    run_headline(c)
    run_sprites(c)
    run_players(c)
    run_site(c)
    print("all analyses completed")


@task(help={"port": "Preferred port (default 8000); the next free one is used if busy."})
def serve(c, port=8000):
    """Serve output_data/site over http with Range support (viewers need http, not file://)."""
    from analysis.serve import make_server

    server = make_server(c.config.get("site_dir"), port=int(port), fallback=50)
    print(f"🌐 http://localhost:{server.server_port}/  (Ctrl-C to stop; HTTP Range supported)",
          flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


@task
def verify(c):
    """Check the generated site: headline matches the tables, no third-party loads."""
    from analysis.verify import verify_site

    problems = verify_site(
        Path(c.config.get("site_dir")), _src(c, "statistics"),
        players=c.config.get("players", []),
        site_budget_bytes=c.config.get("site_budget_bytes"),
        video=c.config.get("video"),
    )
    if problems:
        for p in problems:
            print(f"❌ {p}")
        raise Exit(code=1)
    print("✅ site verified")


@task
def clean(c):
    """Remove generated site files (keeps nothing under output_data/site except .nojekyll)."""
    import shutil

    site = Path(c.config.get("site_dir"))
    if site.exists():
        shutil.rmtree(site)
    site.mkdir(parents=True)
