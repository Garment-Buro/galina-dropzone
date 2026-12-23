"""Run under the deployment lock after a healthy Atelier release. Dry run by default."""
import argparse
import re
import subprocess
import time
from pathlib import Path

REPO = "galina-dropzone-app"
ROOT = Path.home() / "galina-dropzone-backups"
APP = REPO + "-1"
RELEASE = re.compile(r"(?:main-[0-9a-f]{10}-[A-Za-z0-9]{8}|atelier-[0-9a-f]{7}(?:-[0-9]{14})?)")
MANAGED = re.compile(r"(?:ci-[0-9a-f]{40}|before-main-[0-9a-f]{10}-[A-Za-z0-9]{8}|(?:before-)?atelier-[0-9a-f]{7}-[0-9]{14})")


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def cleanup(apply):
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise RuntimeError("Unexpected backup directory")
    current, health = docker("inspect", "-f", "{{.Image}} {{.State.Health.Status}}", APP).split()
    if health != "healthy" or current != docker("image", "inspect", "-f", "{{.Id}}", REPO + ":latest"):
        raise RuntimeError("Active release is not healthy or latest")
    containers = docker("ps", "-aq").split()
    protected = set(docker("inspect", "-f", "{{.Image}}", *containers).split())
    images = {}
    for line in docker("image", "ls", "--no-trunc", "--format", "{{.Repository}}:{{.Tag}} {{.ID}}", REPO).splitlines():
        tag, image = line.split()
        if tag.startswith(REPO + ":"):
            images[tag] = image

    releases = []
    for path in ROOT.iterdir():
        if not RELEASE.fullmatch(path.name) or path.is_symlink() or not path.is_dir():
            continue
        previous = path / "previous"
        if not previous.is_file() or previous.is_symlink():
            continue
        image = previous.read_text().strip()
        if not re.fullmatch("sha256:[a-f0-9]{64}", image):
            raise RuntimeError("Invalid previous image reference")
        releases.append((previous.stat().st_mtime, path, image))

    keep = set()
    retained = set()
    for _, path, image in sorted(releases, reverse=True):
        if image == current or image in keep or image not in images.values():
            continue
        if not all((path / name).is_file() for name in ("before.sqlite", "rollback.sh")):
            continue
        keep.add(image)
        retained.add(path)
        if len(keep) == 3:
            break
    if len(keep) < 3:
        raise RuntimeError("Missing rollback images, skipping cleanup")
    protected.update(keep)
    cutoff = time.time() - 14 * 86400
    for tag, image in images.items():
        if image not in protected and MANAGED.fullmatch(tag.split(":", 1)[1]):
            print("Expired image tag", tag)
            if apply:
                docker("image", "rm", "--no-prune", tag)
    # Delete only known deployment files. Never follow links or remove unknown files.
    for date, path, image in releases:
        if path in retained or date >= cutoff or not path.name.startswith("main-"):
            continue
        files = list(path.iterdir())
        allowed = {"before.sqlite", "revision", "previous", "restart.sh", "rollback.sh"}
        if not all(f.name in allowed and not f.is_symlink() and f.is_file() and f.stat().st_mtime < cutoff for f in files):
            continue
        print("Expired backup", path.name)
        if apply:
            for file in files:
                file.unlink()
            path.rmdir()
    print("Protected rollback releases:", ", ".join(sorted(p.name for p in retained)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    cleanup(parser.parse_args().apply)
