import * as fs from 'fs';
import * as path from 'path';
import type { PhoneAppReaderKind, PhoneAppSummary, PhoneAppMessage } from '../../../../src/shared/types';
import type { PhoneBackupExportContext } from './types';
import { sanitizePathSegment, uniqueFilePath } from './sanitize';
import { formatConversationMd, type AttachmentRef } from './markdown';

function throwIfCancelled(ctx: PhoneBackupExportContext): void {
  if (ctx.isCancelled?.()) throw new Error('Phone backup export cancelled.');
}

async function fetchAllAppMessages(
  ctx: PhoneBackupExportContext,
  location: import('../../../../src/shared/types').ManagedLocation,
  kind: PhoneAppReaderKind,
  chatId: string,
): Promise<PhoneAppMessage[]> {
  const all: PhoneAppMessage[] = [];
  let beforeId: string | undefined;

  for (;;) {
    const result = await ctx.phoneBrowser.getAppDataService().getAppMessages(location, kind, {
      chatId,
      beforeId,
      limit: 200,
    });
    if (result.messages.length === 0) break;
    all.unshift(...result.messages);
    if (!result.hasMore) break;
    beforeId = result.messages[0]?.id;
    if (!beforeId) break;
  }

  return all;
}

async function copyAppFileTree(
  ctx: PhoneBackupExportContext,
  location: import('../../../../src/shared/types').ManagedLocation,
  app: PhoneAppSummary,
  destRoot: string,
  prefix = '',
  depth = 0,
): Promise<number> {
  if (depth > 8) return 0;
  throwIfCancelled(ctx);

  const listing = await ctx.phoneBrowser.getAppDataService().listAppFiles(location, app.id, prefix, {
    limit: 500,
  });
  let copied = 0;

  for (const entry of listing.entries) {
    throwIfCancelled(ctx);
    if (entry.isDirectory) {
      copied += await copyAppFileTree(ctx, location, app, destRoot, entry.relativePath, depth + 1);
      continue;
    }

    const lower = entry.relativePath.toLowerCase();
    if (lower.includes('/cache/') || lower.includes('/.thumbnails/')) continue;

    try {
      const src = await ctx.phoneBrowser.getAppDataService().resolveAppFile(location, app.id, entry.relativePath);
      const rel = entry.relativePath.replace(/\\/g, '/');
      const outPath = uniqueFilePath(path.join(destRoot, path.dirname(rel)), path.basename(rel));
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.copyFileSync(src, outPath);
      copied++;
    } catch {
      // skip unreadable files
    }
  }

  return copied;
}

export async function exportAppSandboxes(ctx: PhoneBackupExportContext): Promise<void> {
  let totalFiles = 0;

  for (const location of ctx.sources) {
    throwIfCancelled(ctx);
    const caps = await ctx.phoneBrowser.getCapabilities(location);
    if (!caps.categories.includes('apps') || !caps.apps?.length) continue;

    for (const app of caps.apps) {
      throwIfCancelled(ctx);
      const appDir = path.join(ctx.rootDir, 'apps', sanitizePathSegment(app.id));
      fs.mkdirSync(appDir, { recursive: true });
      try {
        totalFiles += await copyAppFileTree(ctx, location, app, appDir);
      } catch (err) {
        ctx.errors.push({
          category: 'apps',
          detail: `${app.displayName}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  if (totalFiles > 0) {
    ctx.exported.push({ category: 'apps', count: totalFiles });
    writeAppsBrowseIndex(ctx);
  }
}

function writeAppsBrowseIndex(ctx: PhoneBackupExportContext): void {
  const appsDir = path.join(ctx.rootDir, 'apps');
  if (!fs.existsSync(appsDir)) return;

  const entries = fs.readdirSync(appsDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const items = entries
    .map((entry) => `<li><a href="${entry.name}/">${entry.name}</a></li>`)
    .join('\n');

  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Apps</title></head><body>' +
    '<h1>App sandboxes</h1><ul>' +
    items +
    '</ul></body></html>';
  fs.writeFileSync(path.join(appsDir, 'index.html'), html, 'utf8');
}

export async function exportAppReaderChats(
  ctx: PhoneBackupExportContext,
  kind: PhoneAppReaderKind,
): Promise<void> {
  const label = kind === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  let chatCount = 0;

  for (const location of ctx.sources) {
    throwIfCancelled(ctx);
    const chats = await ctx.phoneBrowser.getAppDataService().listAppChats(location, kind);
    if (chats.length === 0) continue;

    const readerDir = path.join(ctx.rootDir, 'apps', kind);
    fs.mkdirSync(readerDir, { recursive: true });

    for (const chat of chats) {
      throwIfCancelled(ctx);
      try {
        const messages = await fetchAllAppMessages(ctx, location, kind, chat.id);
        const chatDir = path.join(readerDir, sanitizePathSegment(chat.title || chat.id));
        fs.mkdirSync(chatDir, { recursive: true });

        const chatSummary: import('../../../../src/shared/types').PhoneChatSummary = {
          id: Number(chat.id) || chatCount + 1,
          title: chat.title,
          lastMessageAt: chat.lastMessageAt,
          preview: chat.preview,
        };
        const phoneMessages: import('../../../../src/shared/types').PhoneMessage[] = messages.map((m, idx) => ({
          id: Number(m.id) || idx + 1,
          chatId: chatSummary.id,
          text: m.text,
          dateMs: m.dateMs,
          isFromMe: m.isFromMe,
          handle: m.handle,
          partyName: m.partyName,
        }));

        const attachmentRefs = new Map<string, AttachmentRef[]>();
        fs.writeFileSync(
          path.join(chatDir, 'conversation.md'),
          formatConversationMd(chatSummary, phoneMessages, attachmentRefs),
          'utf8',
        );
        chatCount++;
      } catch (err) {
        ctx.errors.push({
          category: 'apps',
          detail: `${label} ${chat.title}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  if (chatCount > 0) {
    ctx.exported.push({ category: 'apps', count: chatCount });
  }
}
