/** Search field texts for a photo (all lowercased). */
export type SearchFieldTexts = string[];

export function extractSearchTokens(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const word of lower.split(/\W+/)) {
    if (word) tokens.add(word);
  }
  for (let i = 0; i <= lower.length - 3; i++) {
    tokens.add(lower.slice(i, i + 3));
  }
  return [...tokens];
}

export function buildSearchTokensFromFields(fields: SearchFieldTexts): string[] {
  const tokens = new Set<string>();
  for (const field of fields) {
    for (const token of extractSearchTokens(field)) {
      tokens.add(token);
    }
  }
  return [...tokens];
}

export function fieldsMatchSearchToken(fields: SearchFieldTexts, token: string): boolean {
  return fields.some((field) => field.includes(token));
}

export function fieldsMatchSearchQuery(fields: SearchFieldTexts, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => fieldsMatchSearchToken(fields, token));
}

export class PhotoSearchIndex {
  private fieldsByPhoto = new Map<string, SearchFieldTexts>();
  private postings = new Map<string, Set<string>>();
  revision = 0;

  size(): number {
    return this.fieldsByPhoto.size;
  }

  getFields(photoId: string): SearchFieldTexts | undefined {
    return this.fieldsByPhoto.get(photoId);
  }

  clear(): void {
    this.fieldsByPhoto.clear();
    this.postings.clear();
    this.revision++;
  }

  removePhoto(photoId: string): void {
    const fields = this.fieldsByPhoto.get(photoId);
    if (!fields) return;
    const tokens = buildSearchTokensFromFields(fields);
    for (const token of tokens) {
      const set = this.postings.get(token);
      if (!set) continue;
      set.delete(photoId);
      if (set.size === 0) this.postings.delete(token);
    }
    this.fieldsByPhoto.delete(photoId);
    this.revision++;
  }

  indexPhoto(photoId: string, fields: SearchFieldTexts): void {
    this.removePhoto(photoId);
    const normalized = fields.map((f) => f.toLowerCase()).filter(Boolean);
    if (normalized.length === 0) {
      this.fieldsByPhoto.set(photoId, []);
      return;
    }
    this.fieldsByPhoto.set(photoId, normalized);
    for (const token of buildSearchTokensFromFields(normalized)) {
      let set = this.postings.get(token);
      if (!set) {
        set = new Set();
        this.postings.set(token, set);
      }
      set.add(photoId);
    }
    this.revision++;
  }

  search(candidateIds: Iterable<string>, query: string): Set<string> {
    const trimmed = query.trim();
    if (!trimmed) return new Set(candidateIds);
    const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return new Set(candidateIds);

    let pool: Set<string> | null = null;
    for (const token of tokens) {
      const candidates = this.collectCandidatesForToken(token);
      const verified = new Set<string>();
      for (const id of candidates) {
        const fields = this.fieldsByPhoto.get(id);
        if (fields && fieldsMatchSearchToken(fields, token)) verified.add(id);
      }
      if (pool === null) pool = verified;
      else {
        const next = new Set<string>();
        for (const id of verified) {
          if (pool.has(id)) next.add(id);
        }
        pool = next;
      }
      if (pool.size === 0) return pool;
    }

    const candidateSet = new Set(candidateIds);
    const result = new Set<string>();
    for (const id of pool ?? []) {
      if (candidateSet.has(id)) result.add(id);
    }
    return result;
  }

  private collectCandidatesForToken(token: string): Set<string> {
    const out = new Set<string>();
    const direct = this.postings.get(token);
    if (direct) for (const id of direct) out.add(id);
    if (token.length >= 3) {
      const tri = token.slice(0, 3);
      const triSet = this.postings.get(tri);
      if (triSet) for (const id of triSet) out.add(id);
    }
    return out;
  }
}
