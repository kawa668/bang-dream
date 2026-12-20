from __future__ import annotations

import sys
import tokenize
from pathlib import Path


def main() -> int:
    scripts_dir = Path(__file__).resolve().parent
    python_files = sorted(path for path in scripts_dir.rglob("*.py") if path.is_file())
    if not python_files:
        print("No Python scripts found", file=sys.stderr)
        return 1

    failures = 0
    for path in python_files:
        try:
            with tokenize.open(path) as source_file:
                source = source_file.read()
            compile(source, str(path), "exec")
        except (OSError, SyntaxError, UnicodeDecodeError) as error:
            failures += 1
            print(f"{path}: {error}", file=sys.stderr)
        else:
            print(f"Python syntax OK: {path.relative_to(scripts_dir.parent)}")

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
