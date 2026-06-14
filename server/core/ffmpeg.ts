import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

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
