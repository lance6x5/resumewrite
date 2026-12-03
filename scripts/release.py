"""Cut a ResumeWrite release.

    python scripts/release.py patch|minor|major [--dry-run] [--no-commit]

1. Bumps the version in docs/js/version.js (semantic versioning).
2. Moves the "## [Unreleased]" notes in CHANGELOG.md under the new version with today's date,
   and updates the compare links at the bottom.
3. Copies CHANGELOG.md to docs/changelog.md (served to the in-app "What's new" window).
4. Sets every cache-busting tag (?v=...) on local imports and in index.html to the new version.
5. Commits and creates an annotated git tag vX.Y.Z (unless --no-commit). Pushing is left to you:
       git push && git push --tags
"""
import argparse
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_JS = ROOT / "docs/js/version.js"
CHANGELOG = ROOT / "CHANGELOG.md"
CHANGELOG_COPY = ROOT / "docs/changelog.md"
# every file that imports a local module (or links CSS/JS) with a ?v= tag
CACHE_TAGGED = [ROOT / "docs/index.html", *sorted((ROOT / "docs/js").glob("*.js"))]
REPO = "https://github.com/lance6x5/resumewrite"
LF = "\n"  # write Unix line endings on every OS (the repo uses LF)


def bump(version, part):
    major, minor, patch = map(int, version.split("."))
    if part == "major":
        return f"{major + 1}.0.0"
    if part == "minor":
        return f"{major}.{minor + 1}.0"
    return f"{major}.{minor}.{patch + 1}"


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # changelog notes contain symbols (e.g. →) that Windows consoles can't print by default
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("part", choices=["patch", "minor", "major"])
    ap.add_argument("--dry-run", action="store_true", help="show what would change without writing anything")
    ap.add_argument("--no-commit", action="store_true", help="update files but don't commit or tag")
    ap.add_argument("--trailer", action="append", default=[], help='line appended to the commit message, e.g. "Co-Authored-By: Name <email>"')
    args = ap.parse_args()

    js = VERSION_JS.read_text(encoding="utf-8")
    old = re.search(r'VERSION = "(\d+\.\d+\.\d+)"', js).group(1)
    new, today = bump(old, args.part), date.today().isoformat()

    log = CHANGELOG.read_text(encoding="utf-8")
    m = re.search(r"## \[Unreleased\]\n(.*?)(?=\n## \[)", log, re.S)
    notes = m.group(1).strip() if m else ""
    if not notes:
        sys.exit("CHANGELOG.md has no notes under '## [Unreleased]'. Add them first (### Added / ### Changed / ### Fixed).")

    if git("tag", "--list", f"v{new}"):
        sys.exit(f"Tag v{new} already exists.")

    print(f"Release {old} -> {new} ({today})\n\nNotes:\n{notes}\n")
    if args.dry_run:
        print("Dry run: nothing written.")
        return

    # 1. version file
    js = re.sub(r'VERSION = "[^"]+"', f'VERSION = "{new}"', js)
    js = re.sub(r'RELEASED = "[^"]+"', f'RELEASED = "{today}"', js)
    VERSION_JS.write_text(js, encoding="utf-8", newline=LF)
    # the service worker's cache name: a new name makes browsers install the new release and drop the old cache
    sw = ROOT / "docs/sw.js"
    sw.write_text(re.sub(r'const CACHE = "resumewrite-[^"]+";', f'const CACHE = "resumewrite-{new}";', sw.read_text(encoding="utf-8")), encoding="utf-8", newline=LF)

    # 2. changelog: new section under Unreleased + compare links
    log = log.replace(m.group(0), f"## [Unreleased]\n\n## [{new}] - {today}\n{notes}\n", 1)
    log = re.sub(r"\[Unreleased\]: .*", f"[Unreleased]: {REPO}/compare/v{new}...HEAD\n[{new}]: {REPO}/compare/v{old}...v{new}", log, count=1)
    CHANGELOG.write_text(log, encoding="utf-8", newline=LF)

    # 3. copy served to the app
    CHANGELOG_COPY.write_text(log, encoding="utf-8", newline=LF)

    # 4. cache-busting tags
    for f in CACHE_TAGGED:
        s = f.read_text(encoding="utf-8")
        # only literal tags like `app.js?v=1.6.0"`: no spaces, quotes, backticks or ${...} inside
        s = re.sub(r'(\.(?:js|css|md))\?v=[\w.\-]+(["\'])', rf"\1?v={new}\2", s)
        f.write_text(s, encoding="utf-8", newline=LF)

    if args.no_commit:
        print(f"Updated files for v{new}. Commit and tag when ready.")
        return
    git("add", "-A")
    trailers = ("\n\n" + "\n".join(args.trailer)) if args.trailer else ""
    git("commit", "-m", f"Release v{new}\n\n{notes}{trailers}")
    git("tag", "-a", f"v{new}", "-m", f"v{new}\n\n{notes}")
    print(f"Committed and tagged v{new}. Publish with:\n  git push && git push --tags")


if __name__ == "__main__":
    main()
