"""Offline archive verification and current-object S3 backup/restore.

Objects use numeric archive paths, never S3 keys as filesystem paths. Archives
are sensitive operator-controlled input, not application uploads.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import zipfile

ROOT = Path(os.environ.get("BACKUP_ROOT", "/backups"))
HEADERS = ("ContentType", "ContentDisposition", "ContentEncoding", "ContentLanguage", "CacheControl", "Metadata")


def digest(stream):
    result = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        result.update(chunk)
    return result.hexdigest()


def verify(path):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        if manifest["format"] != 1:
            raise ValueError("unsupported format")
        expected = {"manifest.json"}
        keys = set()
        for index, item in enumerate(manifest["objects"]):
            member = f"objects/{index}"
            if item["key"] in keys or not isinstance(item["key"], str):
                raise ValueError("duplicate or invalid key")
            keys.add(item["key"])
            expected.add(member)
            if archive.getinfo(member).file_size != item["size"]:
                raise ValueError("size mismatch")
            with archive.open(member) as stream:
                if digest(stream) != item["sha256"]:
                    raise ValueError("checksum mismatch")
            if set(item["headers"]) - set(HEADERS):
                raise ValueError("unsupported metadata")
        names = archive.namelist()
        if len(names) != len(expected) or set(names) != expected:
            raise ValueError("unexpected archive members")
        return manifest


def backup(client, bucket, name, retention):
    target = ROOT / name
    if target.exists():
        raise ValueError("backup already exists")
    partial = ROOT / (name + ".partial")
    manifest = {"format": 1, "bucket": bucket, "objects": []}
    try:
        with tempfile.TemporaryDirectory(dir=ROOT) as temporary:
            payload = Path(temporary) / "object"
            with zipfile.ZipFile(partial, "x", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
                for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket):
                    for item in page.get("Contents", []):
                        key = item["Key"]
                        head = client.head_object(Bucket=bucket, Key=key)
                        client.download_file(bucket, key, str(payload))
                        if payload.stat().st_size != head["ContentLength"]:
                            raise ValueError("source changed during backup")
                        with payload.open("rb") as stream:
                            checksum = digest(stream)
                        archive.write(payload, f"objects/{len(manifest['objects'])}")
                        manifest["objects"].append({
                            "key": key, "size": head["ContentLength"], "sha256": checksum,
                            "headers": {field: head[field] for field in HEADERS if field in head},
                        })
                archive.writestr("manifest.json", json.dumps(manifest))
            verify(partial)
            partial.rename(target)
        # Only prune complete archives after a verified replacement exists.
        cutoff = time.time() - (retention + 1) * 86400
        for old in ROOT.glob("documents-*.zip"):
            if old != target and old.stat().st_mtime < cutoff:
                old.unlink()
    finally:
        partial.unlink(missing_ok=True)


def restore(client, bucket, name):
    path = ROOT / name
    manifest = verify(path)  # Never upload anything until ALL local bytes verify.
    if client.list_objects_v2(Bucket=bucket, MaxKeys=1).get("KeyCount", 0):
        raise ValueError("restore requires an empty bucket")
    with zipfile.ZipFile(path) as archive, tempfile.TemporaryDirectory(dir=ROOT) as temporary:
        payload = Path(temporary) / "object"
        for index, item in enumerate(manifest["objects"]):
            with archive.open(f"objects/{index}") as source, payload.open("wb") as output:
                import shutil
                shutil.copyfileobj(source, output, 1024 * 1024)
            client.upload_file(str(payload), bucket, item["key"], ExtraArgs=item["headers"])
            # Read back the stored bytes; an HTTP success is not restore evidence.
            response = client.get_object(Bucket=bucket, Key=item["key"])
            try:
                if digest(response["Body"]) != item["sha256"]:
                    raise ValueError("remote checksum mismatch")
            finally:
                response["Body"].close()


def main():
    os.umask(0o077)
    action, name = sys.argv[1:3]
    ROOT.mkdir(parents=True, exist_ok=True)
    if action == "seal":
        if not re.fullmatch(r"\d{8}T\d{6}Z", name):
            raise ValueError("invalid stamp")
        database = os.environ["POSTGRES_DB"]
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", database):
            raise ValueError("unsupported database name")
        files = [f"{database}-{name}.dump", f"documents-{name}.zip"]
        verify(ROOT / files[1])
        lines = []
        for filename in files:
            with (ROOT / filename).open("rb") as stream:
                lines.append(f"{digest(stream)}  {filename}\n")
        with (ROOT / f"pair-{name}.sha256").open("x") as output:
            output.writelines(lines)
    else:
        if not re.fullmatch(r"documents-\d{8}T\d{6}Z\.zip", name):
            raise ValueError("invalid archive name")
        import boto3
        client = boto3.client("s3", endpoint_url=os.environ["S3_ENDPOINT"])
        bucket = os.environ["S3_BUCKET"]
        if action == "backup":
            retention = int(sys.argv[3])
            if retention < 1:
                raise ValueError("invalid retention")
            backup(client, bucket, name, retention)
        elif action == "restore":
            restore(client, bucket, name)
        else:
            raise ValueError("invalid action")
    print(f"{action}: verified and complete")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # SDK exceptions can contain credentials, object keys or private endpoints.
        print("backup/restore: FAILED; inspect storage availability and protected backup files", file=sys.stderr)
        sys.exit(1)
