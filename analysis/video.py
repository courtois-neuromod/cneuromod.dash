"""Encode the dataset's announcement video for the landing page (720p mp4 and a poster)."""

import hashlib
import json
import subprocess
from pathlib import Path

NAME = "announcement"


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _source_commit(source):
    """Commit of the repo the source video was rendered in, and whether it was clean."""
    try:
        run = lambda *a: subprocess.run(["git", *a], cwd=source.parent, check=True,  # noqa: E731
                                        capture_output=True, text=True).stdout.strip()
        return run("rev-parse", "--short", "HEAD"), run("status", "--porcelain") == ""
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None, None


def encode_video(cfg, out_dir, force=False):
    out_dir = Path(out_dir)
    mp4, poster = out_dir / f"{NAME}.mp4", out_dir / f"{NAME}.jpg"
    if mp4.exists() and poster.exists() and not force:
        print(f"⏭️  {mp4} exists (use --force to re-encode)")
        return
    source = Path(cfg["source"]).expanduser().resolve()
    if not source.exists():
        raise FileNotFoundError(f"{source} missing: render cneuromod.video first")
    out_dir.mkdir(parents=True, exist_ok=True)
    # H.264 high profile, yuv420p and faststart: plays in every browser and starts before it
    # has fully downloaded.
    vcodec = ["-c:v", "libx264", "-preset", "slow", "-crf", str(cfg["crf"]),
              "-pix_fmt", "yuv420p", "-profile:v", "high"]
    acodec = ["-c:a", "aac", "-b:a", str(cfg["audio_bitrate"])]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(source),
                    "-vf", f"scale=-2:{cfg['height']}", *vcodec, *acodec,
                    "-movflags", "+faststart", str(mp4)], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(cfg["poster_s"]), "-i", str(mp4),
                    "-frames:v", "1", "-q:v", "3", str(poster)], check=True)
    commit, clean = _source_commit(source)
    (out_dir / f"{NAME}.json").write_text(json.dumps({
        "source": cfg["source"],
        "source_sha256": _sha256(source),
        "source_repo_commit": commit,
        "source_repo_clean": clean,
        "height": cfg["height"], "crf": cfg["crf"], "audio_bitrate": cfg["audio_bitrate"],
        "poster_s": cfg["poster_s"],
        "youtube": cfg["youtube"],
    }, indent=2) + "\n")
    print(f"🎬 {mp4}: {mp4.stat().st_size / 1e6:.1f} MB")
