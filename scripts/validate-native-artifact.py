#!/usr/bin/env python3
"""Inspect the actual linked artifact architecture and GUI dependencies (no SDK needed)."""
import argparse, hashlib, json, struct
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("artifact", type=Path)
p.add_argument("--arch", choices=["x86_64", "arm64", "wasm32"], required=True)
p.add_argument("--report", type=Path, required=True)
p.add_argument("--android", action="store_true", help="Require Android self-contained runtime and 16 KiB load alignment")
a = p.parse_args()
b = a.artifact.read_bytes()
deps = []
if b[:2] == b"MZ":
    pe = struct.unpack_from("<I", b, 60)[0]
    assert b[pe:pe+4] == b"PE\0\0", "invalid PE signature"
    machine, sections, _, _, _, optional_size = struct.unpack_from("<HHIIIH", b, pe+4)
    arch = {0x8664: "x86_64", 0xaa64: "arm64"}.get(machine, hex(machine))
    optional = pe+24
    assert struct.unpack_from("<H", b, optional)[0] == 0x20b, "expected PE32+"
    table = optional+optional_size
    def offset(rva):
        for i in range(sections):
            size, va, raw_size, raw = struct.unpack_from("<IIII", b, table+i*40+8)
            if va <= rva < va+max(size, raw_size):
                return raw+rva-va
        raise ValueError("RVA outside sections")
    imports = struct.unpack_from("<I", b, optional+120)[0]
    if imports:
        pos = offset(imports)
        while any(b[pos:pos+20]):
            name = offset(struct.unpack_from("<I", b, pos+12)[0])
            deps.append(b[name:b.index(0, name)].decode())
            pos += 20
    fmt = "PE"
elif b[:4] == b"\x7fELF":
    assert b[4:6] == bytes([2, 1]), "expected little endian ELF64"
    arch = {62: "x86_64", 183: "arm64"}.get(struct.unpack_from("<H", b, 18)[0])
    shoff = struct.unpack_from("<Q", b, 40)[0]
    shsize, shcount = struct.unpack_from("<HH", b, 58)
    sections = [struct.unpack_from("<IIQQQQIIQQ", b, shoff+i*shsize) for i in range(shcount)]
    for s in sections:
        if s[1] == 6:
            strings = sections[s[6]]
            for pos in range(s[4], s[4]+s[5], s[9]):
                tag, value = struct.unpack_from("<qQ", b, pos)
                if tag == 1:
                    start = strings[4]+value
                    deps.append(b[start:b.index(0, start)].decode())
    if a.android:
        phoff = struct.unpack_from("<Q", b, 32)[0]
        phsize, phcount = struct.unpack_from("<HH", b, 54)
        loads = [struct.unpack_from("<IIQQQQQQ", b, phoff+i*phsize) for i in range(phcount)]
        assert all(segment[7] >= 16384 for segment in loads if segment[0] == 1), "Android PT_LOAD alignment below 16 KiB"
        assert "libc++_shared.so" not in deps, "Android must use bundled static libc++"
        assert not any("libc.so.6" in name or "ld-linux" in name for name in deps), "glibc is not Android compatible"
    fmt = "ELF"
elif b[:4] == b"\xcf\xfa\xed\xfe":
    import subprocess
    arch = {0x100000c: "arm64", 0x1000007: "x86_64"}.get(struct.unpack_from("<I", b, 4)[0])
    deps = [line.strip().split(" (", 1)[0] for line in subprocess.check_output(["otool", "-L", str(a.artifact)], text=True).splitlines()[1:]]
    fmt = "Mach-O"
elif b[:8] == b"\0asm\x01\0\0\0":
    arch, fmt = "wasm32", "WASM"
else:
    raise ValueError("unsupported binary format")
assert arch == a.arch, f"expected {a.arch}, got {arch}"
for dependency in deps:
    name = dependency.lower()
    assert not any(x in name for x in ["user32", "gdi32", "opengl", "libgl.", "libegl", "libgles", "libx11", "libxcb", "libvtk", "freeimage", "uikit", "appkit"]), f"GUI dependency: {dependency}"
a.report.parent.mkdir(parents=True, exist_ok=True)
a.report.write_text(json.dumps({"artifact": str(a.artifact.resolve()), "format": fmt, "architecture": arch, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest(), "dependencies": deps, "headless": True}, indent=2)+"\n")
print(a.report.read_text())
