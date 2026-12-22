"""Package a pinned Linux CPython runtime and wheels for the Netlify adapter."""

import hashlib
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

# From the python-build-standalone release manifest. Check the digest before packaging.
url = "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"
checksum = "482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad"
target = Path(".python-runtime")
target.mkdir(exist_ok=True)
runtime = target / "cpython.tar.gz"
if not runtime.exists():
    with urlopen(url, timeout=90) as src, runtime.open("wb") as dst:
        shutil.copyfileobj(src, dst)
if hashlib.sha256(runtime.read_bytes()).hexdigest() != checksum:
    raise RuntimeError("Invalid runtime checksum")

with TemporaryDirectory() as vendor:
    platforms = [
        item
        for version in range(34, 16, -1)
        for item in ("--platform", f"manylinux_2_{version}_x86_64")
    ]
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "--only-binary=:all:",
            "--no-compile",
            "--target",
            vendor,
            "--python-version",
            "3.12",
            "--implementation",
            "cp",
            "--abi",
            "cp312",
            *platforms,
            "--platform",
            "manylinux2014_x86_64",
            "-r",
            "requirements.txt",
        ],
        check=True,
    )
    shutil.make_archive(str(target / "vendor"), "gztar", vendor)
