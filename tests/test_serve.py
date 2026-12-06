import http.client
import os
import threading

import pytest

os.environ["SITE_SERVE_QUIET"] = "1"

from analysis.serve import make_server, parse_range  # noqa: E402


@pytest.fixture
def server(tmp_path):
    root = tmp_path / "root"
    root.mkdir()
    (root / "index.html").write_text("<p>hi</p>")
    (root / "v.bin").write_bytes(bytes(range(100)))
    (tmp_path / "secret.txt").write_text("secret")
    srv = make_server(root, port=0)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_port
    srv.shutdown()
    srv.server_close()


def get(port, path, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port)
    conn.request("GET", path, headers=headers or {})
    r = conn.getresponse()
    body = r.read()
    conn.close()
    return r, body


def test_full_and_index(server):
    r, body = get(server, "/")
    assert r.status == 200 and body == b"<p>hi</p>"


def test_range_206(server):
    r, body = get(server, "/v.bin", {"Range": "bytes=10-19"})
    assert r.status == 206
    assert r.getheader("Content-Range") == "bytes 10-19/100"
    assert body == bytes(range(10, 20))


def test_range_416(server):
    r, _ = get(server, "/v.bin", {"Range": "bytes=500-"})
    assert r.status == 416
    assert r.getheader("Content-Range") == "bytes */100"


def test_traversal(server):
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/a/..%2fsecret.txt"):
        r, _ = get(server, path)
        assert r.status == 404


def test_parse_range():
    assert parse_range("bytes=-5", 100) == (95, 99)
    assert parse_range("bytes=0-", 100) == (0, 99)
    assert parse_range("garbage", 100) is None
