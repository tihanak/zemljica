"""Čitanje .om datoteka s javnog AWS spremišta u blokovima (malo zahtjeva umjesto tisuća)."""
import threading, requests, omfiles, numpy as np
B = 1 << 18
class FS:
    """Najmanje što omfiles traži od fsspec-a: veličina i raspon bajtova; blokovi se pamte."""
    protocol = 's3'; async_impl = False
    def __init__(s): s.l = threading.local(); s.blocks = {}; s.size_ = {}
    def ses(s):
        if not hasattr(s.l, 's'): s.l.s = requests.Session()
        return s.l.s
    def url(s, p): return 'https://openmeteo.s3.amazonaws.com/' + p
    def size(s, p):
        if p not in s.size_:
            r = s.ses().head(s.url(p), timeout=30); r.raise_for_status(); s.size_[p] = int(r.headers['content-length'])
        return s.size_[p]
    def info(s, p): return {'size': s.size(p), 'name': p, 'type': 'file'}
    def get(s, p, a, b):
        for k in range(5):
            try:
                r = s.ses().get(s.url(p), headers={'Range': f'bytes={a}-{b-1}'}, timeout=60); r.raise_for_status(); return r.content
            except Exception:
                if k == 4: raise
    def cat_file(s, path, start=None, end=None, **k):
        p = path
        n = s.size(p); start = start or 0; end = n if end is None else min(end, n)
        out = b''
        for i in range(start // B, (end - 1) // B + 1):
            d = s.blocks.get((p, i))
            if d is None: d = s.blocks[(p, i)] = s.get(p, i * B, min(n, (i + 1) * B))
            out += d[max(0, start - i * B): end - i * B]
        return out
def read(path, sl):
    fs = FS(); return omfiles.OmFileReader.from_fsspec(fs, path)[sl], fs
