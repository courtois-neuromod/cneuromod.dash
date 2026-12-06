import struct

from analysis.verify import _has_audio_track


def box(kind, payload=b""):
    return struct.pack(">I4s", 8 + len(payload), kind) + payload


def mp4(handler):
    hdlr = box(b"hdlr", b"\0" * 8 + handler + b"\0" * 12)
    return box(b"ftyp", b"isom") + box(b"moov", box(b"trak", box(b"mdia", hdlr)))


def test_audio_detected(tmp_path):
    (tmp_path / "a.mp4").write_bytes(mp4(b"soun"))
    assert _has_audio_track(tmp_path / "a.mp4")


def test_video_only(tmp_path):
    (tmp_path / "v.mp4").write_bytes(mp4(b"vide"))
    assert not _has_audio_track(tmp_path / "v.mp4")
