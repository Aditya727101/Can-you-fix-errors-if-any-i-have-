import React, { useEffect, useRef } from 'react';
import {
  getTerrainHeight,
  getWorldLayout,
  MAP_HALF,
  MAP_SIZE,
  POINTS_OF_INTEREST,
  ROAD_SEGMENTS,
} from '../../shared/config/mapData';
import { SafeZoneState } from '../../shared/types/protocol';

interface MinimapCanvasProps {
  size: number;
  fullMap?: boolean;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  zone: SafeZoneState | null;
  gunfire: Array<{ x: number; z: number; time: number }>;
}

// Pre-render static island terrain + roads + buildings bitmap once for 60fps zero-cost minimap redraws
let cachedBaseMap: HTMLCanvasElement | null = null;

function getBaseIslandBitmap(): HTMLCanvasElement {
  if (cachedBaseMap) return cachedBaseMap;
  const res = 360;
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d')!;

  const img = ctx.createImageData(res, res);
  for (let py = 0; py < res; py++) {
    for (let px = 0; px < res; px++) {
      const wx = (px / res) * MAP_SIZE - MAP_HALF;
      const wz = (py / res) * MAP_SIZE - MAP_HALF;
      const h = getTerrainHeight(wx, wz);

      let r = 20;
      let g = 66;
      let b = 92;
      if (h >= 0.05) {
        if (h < 1.9) {
          r = 186;
          g = 166;
          b = 122;
        } else if (h > 19.5) {
          r = 126;
          g = 132;
          b = 120;
        } else {
          const elev = Math.min(1, h / 18);
          r = Math.round(62 + elev * 38);
          g = Math.round(108 + elev * 28);
          b = Math.round(62 + elev * 18);
        }
      }
      const idx = (py * res + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const toCanvas = (wx: number, wz: number): [number, number] => [
    ((wx + MAP_HALF) / MAP_SIZE) * res,
    ((wz + MAP_HALF) / MAP_SIZE) * res,
  ];

  // Draw roads
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const seg of ROAD_SEGMENTS) {
    ctx.lineWidth = Math.max(2, (seg.width / MAP_SIZE) * res * 1.4);
    ctx.beginPath();
    seg.points.forEach(([x, z], i) => {
      const [cx, cy] = toCanvas(x, z);
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  // Draw buildings
  const layout = getWorldLayout();
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  for (const b of layout.buildings) {
    const [cx, cy] = toCanvas(b.x, b.z);
    const bw = Math.max(2.5, (b.width / MAP_SIZE) * res);
    const bh = Math.max(2.5, (b.depth / MAP_SIZE) * res);
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
  }

  cachedBaseMap = canvas;
  return canvas;
}

export const MinimapCanvas: React.FC<MinimapCanvasProps> = ({
  size,
  fullMap = false,
  playerX,
  playerZ,
  playerYaw,
  zone,
  gunfire,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const base = getBaseIslandBitmap();
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(base, 0, 0, size, size);

    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx + MAP_HALF) / MAP_SIZE) * size,
      ((wz + MAP_HALF) / MAP_SIZE) * size,
    ];
    const scaleR = (worldR: number) => (worldR / MAP_SIZE) * size;

    // Storm tint outside current safe zone
    if (zone) {
      const [zx, zy] = toPx(zone.currentX, zone.currentZ);
      const zr = scaleR(zone.currentRadius);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.arc(zx, zy, Math.max(1, zr), 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(14, 116, 144, 0.38)';
      ctx.fill();
      ctx.restore();

      // Current safe zone ring
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = fullMap ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.arc(zx, zy, Math.max(1, zr), 0, Math.PI * 2);
      ctx.stroke();

      // Next safe zone destination dashed ring
      const [tx, ty] = toPx(zone.targetX, zone.targetZ);
      const tr = scaleR(zone.targetRadius);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = fullMap ? 2 : 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(1, tr), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // POI Labels
    ctx.font = fullMap ? '700 12px "Chakra Petch", sans-serif' : '700 8.5px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const poi of POINTS_OF_INTEREST) {
      const [px, py] = toPx(poi.x, poi.z);
      ctx.fillStyle = 'rgba(9, 13, 20, 0.82)';
      ctx.fillText(fullMap ? poi.name.toUpperCase() : poi.shortName, px + 1, py + 1);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(fullMap ? poi.name.toUpperCase() : poi.shortName, px, py);
    }

    // Nearby gunfire blips
    const now = performance.now();
    for (const g of gunfire) {
      const age = (now - g.time) / 2200;
      if (age > 1) continue;
      const [gx, gy] = toPx(g.x, g.z);
      ctx.fillStyle = `rgba(248, 113, 113, ${1 - age})`;
      ctx.beginPath();
      ctx.arc(gx, gy, fullMap ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player directional chevron
    const [plX, plY] = toPx(playerX, playerZ);
    ctx.save();
    ctx.translate(plX, plY);
    // In canvas, -Y is North (-Z in world); yaw=0 faces -Z
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, fullMap ? -9 : -6.5);
    ctx.lineTo(fullMap ? 6 : 4.5, fullMap ? 7 : 5);
    ctx.lineTo(0, fullMap ? 3.5 : 2.2);
    ctx.lineTo(fullMap ? -6 : -4.5, fullMap ? 7 : 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [size, fullMap, playerX, playerZ, playerYaw, zone, gunfire]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="block rounded-md border border-slate-600/70"
    />
  );
};
