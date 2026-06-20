"""Recover a person deleted from library.db using stale people.json + face backups."""
from __future__ import annotations

import json
import math
import os
import shutil
import sqlite3
import struct
import time
from pathlib import Path

USER_DATA = Path(os.environ["APPDATA"]) / "media-manager"
AUTO_ASSIGN_MIN_SCORE = 0.5
AUTO_ASSIGN_MIN_MARGIN = 0.18


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    return dot / (na * nb) if na and nb else 0.0


def blob_to_embedding(blob: bytes) -> list[float]:
    n = len(blob) // 4
    return list(struct.unpack("<" + "f" * n, blob[: n * 4]))


def load_person_from_json(name_query: str) -> dict:
    with open(USER_DATA / "people.json", encoding="utf-8") as f:
        people = json.load(f).get("people", {})
    q = name_query.lower()
    matches = [p for p in people.values() if q in p["name"].lower()]
    if not matches:
        raise SystemExit(f'No person matching "{name_query}" in people.json')
    if len(matches) > 1:
        raise SystemExit(
            "Multiple matches:\n" + "\n".join(f"- {p['name']} ({p['id']})" for p in matches)
        )
    return matches[0]


def backup_face_ids(person_id: str) -> set[str]:
    ids: set[str] = set()
    for path in sorted(USER_DATA.glob("faces.json.bak-*"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except OSError:
            continue
        for face_id, face in (data.get("faces") or {}).items():
            if face.get("personId") == person_id:
                ids.add(face_id)
    return ids


def person_profiles(cur: sqlite3.Cursor) -> list[tuple[str, list[float]]]:
    rows = cur.execute(
        """
        SELECT p.id, f.embedding
        FROM people p
        JOIN faces f ON f.id = p.representative_face_id
        WHERE f.embedding IS NOT NULL
        """
    ).fetchall()
    profiles: list[tuple[str, list[float]]] = []
    for person_id, blob in rows:
        if blob:
            profiles.append((person_id, blob_to_embedding(blob)))
    return profiles


def best_match(
    embedding: list[float],
    profiles: list[tuple[str, list[float]]],
    min_score: float,
    min_margin: float,
) -> str | None:
    scored = sorted(
        ((cosine(embedding, prof), person_id) for person_id, prof in profiles),
        reverse=True,
    )
    if not scored or scored[0][0] < min_score:
        return None
    if len(scored) > 1 and scored[0][0] - scored[1][0] < min_margin:
        return None
    return scored[0][1]


def main() -> None:
    import sys

    dry_run = "--dry-run" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    name_query = " ".join(args).strip() or "Darren Downtain"

    person = load_person_from_json(name_query)
    person_id = person["id"]
    rep_face_id = person.get("representativeFaceId")

    db_path = USER_DATA / "library.db"
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    existing = cur.execute("SELECT id FROM people WHERE id = ?", (person_id,)).fetchone()
    if existing:
        count = cur.execute(
            "SELECT COUNT(*) FROM faces WHERE person_id = ?", (person_id,)
        ).fetchone()[0]
        print(f"{person['name']} already exists in the library database ({count} face(s)).")
        print("To re-link faces, run: python scripts/relink-person-faces.py \"Darren Downtain\"")
        return

    backup_ids = backup_face_ids(person_id)
    existing_backup = {
        row[0]
        for row in cur.execute(
            f"SELECT id FROM faces WHERE id IN ({','.join('?' * len(backup_ids)) or 'NULL'})",
            tuple(backup_ids),
        ).fetchall()
    } if backup_ids else set()

    print(f"Recovering {person['name']} ({person_id})")
    print(f"- backup face ids: {len(backup_ids)} ({len(existing_backup)} still in library)")
    print(f"- representative face: {rep_face_id}")

    if dry_run:
        print("Dry run — no changes made.")
        return

    backup_copy = db_path.with_suffix(f".db.recover-backup-{int(time.time())}")
    shutil.copy2(db_path, backup_copy)
    print(f"Backed up library.db to {backup_copy.name}")

    cur.execute(
        """
        INSERT INTO people (id, name, created_at, is_placeholder, representative_face_id)
        VALUES (?, ?, ?, 0, ?)
        """,
        (person_id, person["name"], person["createdAt"], rep_face_id),
    )

    assign_ids = set(existing_backup)
    if rep_face_id:
        if cur.execute("SELECT id FROM faces WHERE id = ?", (rep_face_id,)).fetchone():
            assign_ids.add(rep_face_id)

    profiles = person_profiles(cur)
    avatar = person.get("avatarEmbedding") or []
    if avatar:
        profiles.append((person_id, avatar))

    auto_ids: set[str] = set()
    for face_id, blob in cur.execute(
        "SELECT id, embedding FROM faces WHERE person_id IS NULL AND embedding IS NOT NULL"
    ):
        emb = blob_to_embedding(blob)
        if len(emb) != len(avatar):
            continue
        match_id = best_match(emb, profiles, AUTO_ASSIGN_MIN_SCORE, AUTO_ASSIGN_MIN_MARGIN)
        if match_id == person_id:
            auto_ids.add(face_id)

    assign_ids |= auto_ids

    for face_id in assign_ids:
        cur.execute("UPDATE faces SET person_id = ? WHERE id = ?", (person_id, face_id))

    conn.commit()
    conn.close()

    print(
        f"Done. Assigned {len(assign_ids)} face(s) "
        f"({len(existing_backup)} from backup, {len(auto_ids)} via auto-match)."
    )
    print("Restart Media Manager (or refresh People) to see the restored person.")


if __name__ == "__main__":
    main()
