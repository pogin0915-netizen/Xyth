import { useEffect, useId, useRef, useState, type HTMLAttributes, type PointerEvent } from 'react';

/** Width of the curved rim that bends what is behind the pane. */
const BEZEL = 22;
const STRENGTH = 34;

/**
 * A displacement map for a rounded rectangle: neutral in the flat middle, and
 * pointing inward near the rim, so the edge magnifies like a lens.
 */
function lensMap(width: number, height: number, radius: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  const halfW = width / 2;
  const halfH = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - halfW;
      const dy = y + 0.5 - halfH;
      const qx = Math.abs(dx) - (halfW - radius);
      const qy = Math.abs(dy) - (halfH - radius);
      let nx = 0;
      let ny = 0;
      let inside: number;
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy);
        inside = radius - length;
        nx = (qx / length) * Math.sign(dx);
        ny = (qy / length) * Math.sign(dy);
      } else if (qx > qy) {
        inside = radius - qx;
        nx = Math.sign(dx);
      } else {
        inside = radius - qy;
        ny = Math.sign(dy);
      }
      const bend = inside < BEZEL ? (1 - Math.max(0, inside) / BEZEL) ** 2 : 0;
      const i = (y * width + x) * 4;
      image.data[i] = 128 - nx * bend * 127;
      image.data[i + 1] = 128 - ny * bend * 127;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

interface Props extends HTMLAttributes<HTMLDivElement> {
  /** Adds true edge refraction. Reserve it for panes with something behind them. */
  refract?: boolean;
}

/** Layered glass: blur, a lensing rim, a lit edge and a highlight that follows the pointer. */
export function Glass({ refract = false, className = '', children, style, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const filterId = `lens-${useId().replace(/[^a-z0-9]/gi, '')}`;
  const [lens, setLens] = useState<{ width: number; height: number; map: string } | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!refract || !element) return;
    let timer = 0;
    const measure = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !height) return;
      const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      setLens({ width, height, map: lensMap(width, height, radius) });
    };
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 80);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [refract]);

  const track = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--glint-x', `${event.clientX - box.left}px`);
    event.currentTarget.style.setProperty('--glint-y', `${event.clientY - box.top}px`);
  };

  const backdrop = lens ? `url(#${filterId}) blur(6px) saturate(1.8) brightness(0.78)` : undefined;

  return (
    <div ref={ref} className={`glass ${className}`} onPointerMove={track}
      style={backdrop ? { ...style, backdropFilter: backdrop } : style} {...rest}>
      {lens && (
        <svg className="glass-filter" aria-hidden="true">
          <filter id={filterId} x="0" y="0" width={lens.width} height={lens.height} filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB">
            <feImage href={lens.map} x="0" y="0" width={lens.width} height={lens.height} result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={STRENGTH} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      {children}
    </div>
  );
}
