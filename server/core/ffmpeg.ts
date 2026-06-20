import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

export interface FfmpegFrameResult {
  buffer: Buffer;
  stderr: string;
}

/** Extract one video frame to an in-memory JPEG via ffmpeg image2pipe. */
export function extractFfmpegFrame(
  sourcePath: string,
  seekSeconds?: string,
): Promise<FfmpegFrameResult> {
  return new Promise((resolve, reject) => {
    const args = ['-nostdin', '-threads', '1'];
    if (seekSeconds !== undefined) args.push('-ss', seekSeconds);
    args.push(
      '-i',
      sourcePath,
      '-an',
      '-sn',
      '-dn',
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      'pipe:1',
    );
    const proc = spawn(ffmpegPath as unknown as string, args, {
      windowsHide: process.platform === 'win32',
    });
    const chunks: Buffer[] = [];
    let stderr = '';
    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on('data', (chunk) => (stderr += chunk));
    proc.on('error', reject);
    proc.on('close', () => {
      const buffer = Buffer.concat(chunks);
      if (buffer.length > 0) {
        resolve({ buffer, stderr });
        return;
      }
      reject(new Error(`ffmpeg produced no frame for ${sourcePath}`));
    });
  });
}

export function runFfmpeg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath as unknown as string, args, {
      windowsHide: process.platform === 'win32',
    });
    let stderr = '';
    proc.stderr.on('data', (chunk) => (stderr += chunk));
    proc.on('error', reject);
    proc.on('close', () => resolve(stderr));
  });
}
