"""Read the bundled ClaWus collector code with an optional, data-only settings folder."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import site
import sys


HERE = Path(__file__).resolve().parent


def data_home():
    configured = os.environ.get("CLAWUS_ROOT")
    paths = []
    if configured and Path(configured).is_absolute():
        paths.append(Path(configured))
    # In a local workspace both the source build and the desktop install sit five
    # directories below the one that holds Mistral/ and Cursor/, or six when they
    # share a project folder.
    for parent in HERE.parents[4:6]:
        paths.append(parent / "Mistral" / "clawus")
    for folder in paths:
        if (folder / "settings.json").is_file() or (folder / "clawus-claude-snapshot.json").is_file():
            return folder
    return Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share") / "ClaWus"


def load_bridge():
    manifest = json.loads((HERE / "connections.json").read_text(encoding="utf-8"))
    for name in ("office_bridge.py", "collectors.py", "cursor_plan.py"):
        module = HERE / name
        if module.is_symlink() or module.resolve().parent != HERE:
            raise ValueError("Unexpected module path")
        actual = hashlib.sha256(module.read_bytes()).hexdigest()
        if manifest.get("files", {}).get(name) != actual:
            raise ValueError("Mismatched ClaWus build")
    # Python runs with -I -B. The optional settings directory never goes on sys.path.
    sys.path.insert(0, str(HERE))
    # Optional keyring / certifi may be installed per-user. Allow their package
    # directory after built-ins without executing any .pth startup scripts.
    packages = site.getusersitepackages()
    if packages and Path(packages).is_dir():
        sys.path.append(packages)
    import office_bridge
    return office_bridge


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    bridge = load_bridge()
    read = bridge.refresh_unmetered if args.refresh else bridge.read_for_office
    value = read(data_home())
    print(json.dumps(value, allow_nan=False))


if __name__ == "__main__":
    main()
