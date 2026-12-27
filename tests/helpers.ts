import { execFileSync } from 'node:child_process';

/** Makes a real tagged MP3 with ffmpeg: a sine tone, optionally with a cover. */
export function makeMp3(
  path: string,
  tags: Record<string, string> = {},
  options: { seconds?: number; cover?: string; frequency?: number } = {},
): void {
  const args = ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
    `sine=frequency=${options.frequency ?? 220}:duration=${options.seconds ?? 3}`];
  if (options.cover) args.push('-i', options.cover, '-map', '0:a', '-map', '1:v', '-c:v', 'copy', '-disposition:v', 'attached_pic');
  args.push('-c:a', 'libmp3lame', '-b:a', '96k', '-id3v2_version', '3');
  for (const [key, value] of Object.entries(tags)) args.push('-metadata', `${key}=${value}`);
  args.push(path);
  execFileSync('ffmpeg', args);
}

export function makeCover(path: string, color = '0x3d5bd8', size = 600): void {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=${size}x${size}`, '-frames:v', '1', path]);
}
