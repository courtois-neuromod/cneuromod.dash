import json

from analysis.players import build_players
from analysis.verify import _backgrounds


def _upstream(root, version="0.8.0", bg_file="bg.webp", bg=b"template", labels=b"labels"):
    """A dataset repository with a built demo player and a one-subject demo bundle."""
    player, bundle = root / "player", root / "bundle"
    player.mkdir(parents=True)
    (player / "index.html").write_text("<!doctype html>")
    (player / "config.json").write_text('{"brainsprite_version": "x"}')
    atlas = bundle / "atlas" / "sub-01"
    atlas.mkdir(parents=True)
    (atlas / bg_file).write_bytes(bg)
    (atlas / "surf_bg.png").write_bytes(b"montage")
    (atlas / "labels.png").write_bytes(labels)
    pj = {"bg_sprite": {}, "sprite": {}, "parcels": [], "surface": {"centers": []}}
    if bg_file != "bg.png":
        pj["bg_file"] = bg_file
    (atlas / "parcels.json").write_text(json.dumps(pj))
    index = {"format_version": version, "kind": "demo", "runs": [],
             "subjects": [{"id": "sub-01", "atlas": "atlas/sub-01"}]}
    (bundle / "index.json").write_text(json.dumps(index))
    return root


def _players(*ids):
    return [{"id": i, "dataset": i, "label": i, "upstream": i, "player_dir": "player",
             "bundle_dir": "bundle"} for i in ids]


def test_identical_backgrounds_are_served_once(tmp_path):
    ups = {"a": _upstream(tmp_path / "a"), "b": _upstream(tmp_path / "b", labels=b"other")}
    site = tmp_path / "site"
    build_players(site, _players("a", "b"), ups, ["a", "b"])
    shared = sorted(p.relative_to(site).as_posix() for p in (site / "shared").rglob("*")
                    if p.is_file())
    assert len(shared) == 2 and {p.rsplit("/", 1)[1] for p in shared} == {"bg.webp",
                                                                          "surf_bg.png"}
    for pid in ("a", "b"):
        atlas = site / pid / "bundle" / "atlas" / "sub-01"
        assert not (atlas / "bg.webp").exists() and not (atlas / "surf_bg.png").exists()
        assert (atlas / "labels.png").exists()
        pj = json.loads((atlas / "parcels.json").read_text())
        assert (atlas / pj["bg_file"]).read_bytes() == b"template"
        assert (atlas / pj["surface"]["bg_file"]).read_bytes() == b"montage"
        assert pj["bg_file"].startswith("../../../../shared/templates/")
        problems = []
        assert len(_backgrounds(site, pid, atlas, problems)) == 2 and problems == []


def test_rebuild_drops_stale_templates(tmp_path):
    site = tmp_path / "site"
    build_players(site, _players("a"), {"a": _upstream(tmp_path / "a")}, ["a"])
    build_players(site, _players("a"), {"a": _upstream(tmp_path / "a2", bg=b"new")}, ["a"])
    assert len(list((site / "shared" / "templates").iterdir())) == 2  # new bg + same montage


def test_bundle_before_0_8_keeps_its_backgrounds_and_fails_verify(tmp_path):
    site = tmp_path / "site"
    ups = {"a": _upstream(tmp_path / "a", version="0.7.0", bg_file="bg.png")}
    build_players(site, _players("a"), ups, ["a"])
    atlas = site / "a" / "bundle" / "atlas" / "sub-01"
    assert (atlas / "bg.png").exists() and not (site / "shared" / "templates").exists()
    problems = []
    _backgrounds(site, "a", atlas, problems)
    assert len(problems) == 2 and all("not in shared/" in p for p in problems)


def test_players_json_carries_the_caption(tmp_path):
    site = tmp_path / "site"
    players = _players("a", "b")
    players[0]["caption"] = "Six 60 s clips."
    build_players(site, players, {p: _upstream(tmp_path / p) for p in ("a", "b")}, ["a", "b"])
    listed = json.loads((site / "data" / "players.json").read_text())
    assert [p["caption"] for p in listed] == ["Six 60 s clips.", ""]


def test_static_player_copies_the_site_only(tmp_path):
    from analysis.verify import _check_player

    up = tmp_path / "floc"
    (up / "site" / "data").mkdir(parents=True)
    (up / "site" / "index.html").write_text("<!doctype html>")
    (up / "site" / "data" / "index.json").write_text("{}")
    site = tmp_path / "out"
    player = {"id": "floc", "dataset": "floc", "kind": "static", "label": "fLoc",
              "upstream": "floc", "player_dir": "site", "max_total_bytes": 10}
    [listed] = build_players(site, [player], {"floc": up}, ["floc"])
    assert listed["kind"] == "static" and listed["src"] == "floc/index.html"
    assert (site / "floc" / "data" / "index.json").is_file()
    assert not (site / "floc" / "bundle").exists()
    problems = _check_player(site, player)
    assert len(problems) == 1 and "max_total_bytes" in problems[0]
