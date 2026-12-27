import { useEffect, useRef, useState } from 'react';
import { useFrame } from '../player/hooks';
import type { Player } from '../player/player';

const INSET = 9;

/** Chamfered outline with a stepped notch in the top edge and base. */
export function framePath(width: number, height: number): string {
  const l = INSET;
  const t = INSET;
  const r = width - INSET;
  const b = height - INSET;
  const cut = Math.min(34, width * 0.07);
  const mid = width / 2;
  const notch = Math.min(width * 0.17, 190);
  const drop = 7;
  return [
    `M ${l + cut} ${t}`,
    `H ${mid - notch} L ${mid - notch + drop} ${t + drop} H ${mid + notch - drop} L ${mid + notch} ${t}`,
    `H ${r - cut} L ${r} ${t + cut}`,
    `V ${b - cut} L ${r - cut} ${b}`,
    `H ${mid + notch} L ${mid + notch - drop} ${b - drop} H ${mid - notch + drop} L ${mid - notch} ${b}`,
    `H ${l + cut} L ${l} ${b - cut}`,
    `V ${t + cut} Z`,
  ].join(' ');
}

export function Frame({ player, playing }: { player: Player; playing: boolean }) {
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const ref = useRef<SVGSVGElement>(null);
  const energy = useRef(0);

  useEffect(() => {
    const resize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // Rise quickly with the bass, settle slowly, so the light breathes instead of flickering.
  useFrame(() => {
    const target = player.level();
    energy.current += (target - energy.current) * (target > energy.current ? 0.25 : 0.05);
    ref.current?.style.setProperty('--energy', energy.current.toFixed(3));
  });

  const path = framePath(size.width, size.height);
  return (
    <svg ref={ref} className={`frame ${playing ? 'is-playing' : ''}`} width={size.width} height={size.height}
      aria-hidden="true">
      <defs>
        <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3d7bff" />
          <stop offset="0.45" stopColor="#8b5cff" />
          <stop offset="0.55" stopColor="#5a3fd6" />
          <stop offset="1" stopColor="#3d7bff" />
        </linearGradient>
      </defs>
      <path className="frame-glow" d={path} />
      <path className="frame-line" d={path} />
      <path className="frame-runner" d={path} pathLength={1000} />
    </svg>
  );
}
