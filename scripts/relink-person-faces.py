"""Re-link faces to a restored person using backup photos + likeness matching."""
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
MIN_PHOTO_FACE_SCORE = 0.45
MIN_DIRECT_SCORE = 0.75
MIN_MARGIN = 0.05


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    return dot / (na * nb) if na and nb else 0.0


def blob_to_embedding(blob: bytes) -> list[float]:
    n = len(blob) // 4
    return list(struct.unpack("<" + "f" * n, blob[: n * 4]))


def load_person(name_query: str) -> tuple[dict, list[float]]:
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
    person = matches[0]
    avatar = person.get("avatarEmbedding") or []
    if not avatar:
        raise SystemExit(f"{person['name']} has no avatar embedding in people.json")
    return person, avatar


def backup_assignments(person_id: str) -> list[dict]:
    rows: list[dict] = []
    seen_photos: set[str] = set()
    for path in sorted(USER_DATA.glob("faces.json.bak-*"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except OSError:
            continue
        for face in (data.get("faces") or {}).values():
            if face.get("personId") != person_id:
                continue
            photo_id = face.get("photoId")
            if not photo_id or photo_id in seen_photos:
                continue
            seen_photos.add(photo_id)
            rows.append(face)
    return rows


def build_rep_profiles(cur: sqlite3.Cursor, exclude_id: str) -> list[tuple[str, list[float]]]:
    profiles: list[tuple[str, list[float]]] = []
    for person_id, blob in cur.execute(
        """
        SELECT p.id, f.embedding
        FROM people p
        JOIN faces f ON f.id = p.representative_face_id
        WHERE p.id != ? AND f.embedding IS NOT NULL
        """,
        (exclude_id,),
    ):
        profiles.append((person_id, blob_to_embedding(blob)))
    return profiles


def score_against_refs(embedding: list[float], refs: list[list[float]]) -> float:
    return max(cosine(embedding, ref) for ref in refs)


def best_person(
    embedding: list[float],
    person_id: str,
    avatar: list[float],
    others: list[tuple[str, list[float]]],
) -> tuple[str | None, float, float]:
    scored = [(person_id, score_against_refs(embedding, [avatar]))]
    for other_id, other_emb in others:
        scored.append((other_id, cosine(embedding, other_emb)))
    scored.sort(key=lambda row: row[1], reverse=True)
    best_id, best_score = scored[0]
    runner_up = scored[1][1] if len(scored) > 1 else 0.0
    return best_id, best_score, best_score - runner_up


def main() -> None:
    import sys

    dry_run = "--dry-run" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    name_query = " ".join(args).strip() or "Darren Downtain"

    person, avatar = load_person(name_query)
    person_id = person["id"]

    db_path = USER_DATA / "library.db"
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    if not cur.execute("SELECT id FROM people WHERE id = ?", (person_id,)).fetchone():
        raise SystemExit(f"{person['name']} is not in library.db — run recover-deleted-person.py first")

    before = cur.execute(
        "SELECT COUNT(*) FROM faces WHERE person_id = ?", (person_id,)
    ).fetchone()[0]

    assign_ids: set[str] = set()
    photo_hits = 0
    direct_hits = 0

    for backup_face in backup_assignments(person_id):
        photo_id = backup_face["photoId"]
        candidates = cur.execute(
            "SELECT id, embedding, person_id FROM faces WHERE photo_id = ? AND embedding IS NOT NULL",
            (photo_id,),
        ).fetchall()
        if not candidates:
            continue
        best: tuple[float, str] | None = None
        for face_id, blob, existing_person in candidates:
            if existing_person and existing_person != person_id:
                continue
            emb = blob_to_embedding(blob)
            if len(emb) != len(avatar):
                continue
            score = cosine(avatar, emb)
            if score < MIN_PHOTO_FACE_SCORE:
                continue
            if best is None or score > best[0]:
                best = (score, face_id)
        if best:
            assign_ids.add(best[1])
            photo_hits += 1

    others = build_rep_profiles(cur, person_id)
    for face_id, blob, existing_person in cur.execute(
        "SELECT id, embedding, person_id FROM faces WHERE embedding IS NOT NULL"
    ):
        if existing_person and existing_person != person_id:
            continue
        emb = blob_to_embedding(blob)
        if len(emb) != len(avatar):
            continue
        match_id, score, margin = best_person(emb, person_id, avatar, others)
        if match_id != person_id:
            continue
        if score < MIN_DIRECT_SCORE or margin < MIN_MARGIN:
            continue
        assign_ids.add(face_id)
        direct_hits += 1

    print(f"Re-linking faces for {person['name']} ({person_id})")
    print(f"- currently assigned: {before}")
    print(f"- backup photos with a match: {photo_hits}")
    print(f"- high-confidence likeness matches: {direct_hits}")
    print(f"- total faces to assign: {len(assign_ids)}")

    if dry_run:
        print("Dry run — no changes made.")
        return

    if not assign_ids:
        print("Nothing to assign.")
        return

    backup_copy = db_path.with_suffix(f".db.relink-backup-{int(time.time())}")
    shutil.copy2(db_path, backup_copy)
    print(f"Backed up library.db to {backup_copy.name}")

    for face_id in assign_ids:
        cur.execute("UPDATE faces SET person_id = ? WHERE id = ?", (person_id, face_id))

    conn.commit()
    after = cur.execute(
        "SELECT COUNT(*) FROM faces WHERE person_id = ?", (person_id,)
    ).fetchone()[0]
    conn.close()

    print(f"Done. {person['name']} now has {after} assigned face(s) (was {before}).")
    print("Refresh People in Media Manager to see the update.")


if __name__ == "__main__":
    main()
